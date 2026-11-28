// The family's queue: every verdict that stopped money and is waiting for a person. Keyed by the
// Decision id, which the contract uses as the approval id (an Approval carries no id of its own).
// ponytail: in memory, like the bank. A restart clears the queue; the audit chain keeps the record.

import type { Approval, Decision, Execution } from "@/server/contract";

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
 * Put a stopped decision in front of the family. Idempotent on the decision id, so a corrected
 * amount updates the row the family is already looking at instead of adding a second one.
 * A decision the family has already ruled on is never silently re-opened.
 */
export function raise(decision: Decision, sessionId: string | null): StoredApproval {
  const existing = approvals.get(decision.id);
  if (existing) {
    if (existing.status === "pending") existing.decision = decision;
    return existing;
  }
  const fresh: StoredApproval = {
    decision,
    status: "pending",
    resolvedBy: null,
    resolvedAt: null,
    execution: null,
    sessionId,
  };
  approvals.set(decision.id, fresh);
  return fresh;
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
  };
}

export function listApprovals(): { pending: Approval[]; resolved: Approval[] } {
  const all = [...approvals.values()];
  return {
    pending: all.filter(open).map(publicApproval),
    resolved: all.filter((a) => !open(a)).map(publicApproval),
  };
}
