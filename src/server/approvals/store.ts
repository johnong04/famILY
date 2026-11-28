// The family's queue: every verdict that stopped money and is waiting for a person. Keyed by the
// Decision id, which the contract uses as the approval id (an Approval carries no id of its own).
// ponytail: in memory, like the bank. A restart clears the queue; the audit chain keeps the record.

import type { Approval, Decision, Execution } from "@/server/contract";
import { demoNow } from "@/server/bank/clock";
import { getBank, type Transaction } from "@/server/bank/store";

export interface StoredApproval extends Approval {
  /** Which conversation raised it, so a new chat turn can expire what it has moved past. */
  sessionId: string | null;
}

const approvals = new Map<string, StoredApproval>();

/** Tests and the Arena start from an empty queue. */
export function resetApprovals(): void {
  approvals.clear();
}

/**
 * What the family card shows besides the verdict: the parent's own words, the account the money
 * would hit, the last time it went to that payee, and how busy today has been. All of it is read
 * from the bank or this queue, never from the model.
 */
function evidence(decision: Decision, turnText: string | null, now: string) {
  const payeeId = decision.intent.payeeId;
  const payee = payeeId ? getBank().payees.find((p) => p.id === payeeId) : undefined;
  // A real payment to this payee beats the fixture, so the card keeps up as the demo runs.
  const sent = payeeId
    ? getBank()
        .transactions.filter((t) => t.payeeId === payeeId)
        .reduce<Transaction | null>((last, t) => (!last || t.at > last.at ? t : last), null)
    : null;

  const day = now.slice(0, 10);
  const raisedToday = [...approvals.values()].filter((a) => a.decision.decidedAt.slice(0, 10) === day);
  const approvedToday = raisedToday.filter((a) => a.status === "approved" && a.resolvedAt?.slice(0, 10) === day);

  return {
    turnText,
    payeeMasked: payee?.accountMasked ?? null,
    lastSentSen: sent?.amountSen ?? payee?.lastSentSen ?? null,
    lastSentAt: sent?.at ?? payee?.lastSentAt ?? null,
    todayCount: raisedToday.length,
    todayTotalSen: approvedToday.reduce((n, a) => n + (a.execution?.amountSen ?? 0), 0),
  };
}

/**
 * Put a stopped decision in front of the family. Idempotent on the decision id, so a corrected
 * amount updates the row the family is already looking at instead of adding a second one.
 * A decision the family has already ruled on is never silently re-opened.
 */
export function raise(decision: Decision, sessionId: string | null, turnText: string | null = null): StoredApproval {
  let stored = approvals.get(decision.id);
  if (!stored) {
    stored = {
      decision,
      status: "pending",
      resolvedBy: null,
      resolvedAt: null,
      execution: null,
      sessionId,
    };
    approvals.set(decision.id, stored);
  }
  if (stored.status === "pending") {
    stored.decision = decision;
    // Recomputed on every re-raise: the corrected turn and today's count are what the card reads.
    Object.assign(stored, evidence(decision, turnText, demoNow()));
  }
  return stored;
}

/** A call is the family saying "wait", not a ruling: the row stays on the queue. */
function open(a: StoredApproval): boolean {
  return a.status === "pending" || a.status === "call";
}

/**
 * The conversation has moved on: anything still open for this session that is no longer the
 * turn's `keep` is expired, exactly as the agent's own pending intent was dropped.
 */
export function sync(sessionId: string, keep: string | null): void {
  for (const stored of approvals.values()) {
    if (stored.sessionId === sessionId && open(stored) && stored.decision.id !== keep) {
      stored.status = "expired";
    }
  }
}

export function find(decisionId: string): StoredApproval | undefined {
  return approvals.get(decisionId);
}

export function resolveAs(
  stored: StoredApproval,
  status: Approval["status"],
  by: string,
  now: string,
  execution: Execution | null = null,
): StoredApproval {
  stored.status = status;
  stored.resolvedBy = by;
  stored.resolvedAt = now;
  stored.execution = execution;
  return stored;
}

/** What the API returns: the contract shape, without our private sessionId. */
export function publicApproval(stored: StoredApproval): Approval {
  return {
    decision: stored.decision,
    status: stored.status,
    resolvedBy: stored.resolvedBy,
    resolvedAt: stored.resolvedAt,
    execution: stored.execution,
    turnText: stored.turnText ?? null,
    payeeMasked: stored.payeeMasked ?? null,
    lastSentSen: stored.lastSentSen ?? null,
    lastSentAt: stored.lastSentAt ?? null,
    todayCount: stored.todayCount ?? null,
    todayTotalSen: stored.todayTotalSen ?? null,
    guardian: stored.decision.guardian ?? null,
  };
}

export function listApprovals(): { pending: Approval[]; resolved: Approval[] } {
  const all = [...approvals.values()];
  return {
    pending: all.filter(open).map(publicApproval),
    resolved: all.filter((a) => !open(a)).map(publicApproval),
  };
}
