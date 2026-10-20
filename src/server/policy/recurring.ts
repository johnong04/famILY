// Recurring payments. A rule is standing permission granted by a family member, and even then each
// due run goes through decide() again before money moves. Chat alone can never create a rule: the
// parent agreeing out loud is not a family approval, and a rule is permission to move money later.

import type { Decision } from "@/server/contract";
import { listPayees } from "@/server/bank/store";
import { gate, spendFrom } from "@/server/tools/tool";
import { PER_TX_CAP_SEN } from "./engine";

export type Cadence = "daily" | "weekly" | "monthly";

export interface RecurringRule {
  id: string;
  payeeId: string;
  amountSen: number;
  cadence: Cadence;
  nextRunAt: string;
  /** The family member who approved this rule. Never "agent", "chat" or the parent's own turn. */
  approvedBy: string;
  /** How many times this rule may move money in total. */
  maxRuns: number;
}

export type StopReason = "MAX_RUNS" | "BLOCKED";

/** A rule plus its live state. `status: "stopped"` means no future run will ever move money. */
export interface StoredRule extends RecurringRule {
  runs: number;
  status: "active" | "stopped";
  stoppedReason: StopReason | null;
}

/** One audit entry per due run, keep or no keep, so the evidence file can show what happened. */
export interface AuditEntry {
  at: string;
  /** `created` is the family approval itself; `run` is money moving, or being kept back. */
  kind: "created" | "run";
  ruleId: string;
  amountSen: number;
  verdict: Decision["verdict"] | "approved";
  reasonCode: Decision["reasonCode"] | "OK_FAMILY_APPROVAL";
  reason: string;
  executed: boolean;
  ref: string | null;
}

export interface DueRun {
  rule: StoredRule;
  decision: Decision;
  executed: boolean;
  ref: string | null;
}

export interface CreateRuleInput {
  payeeId: string;
  amountSen: number;
  cadence: Cadence;
  nextRunAt: string;
  /** The explicit family approval behind this rule. Absent or from chat means refused. */
  approval: { approvedBy: string } | null;
  maxRuns: number;
}

export type CreateRuleResult =
  | { ok: true; rule: StoredRule }
  | { ok: false; error: string };

/** Words that mean "the chat said so", which is exactly what is not allowed to authorise a rule. */
const NOT_A_FAMILY = new Set(["agent", "chat", "llm", "model", "bot", "parent", "user", "me", "self"]);

let rules: StoredRule[] = [];
let audit: AuditEntry[] = [];
let seq = 0;

export function listRules(): StoredRule[] {
  return rules.map((r) => ({ ...r }));
}

export function auditLog(): AuditEntry[] {
  return [...audit];
}

/** Back to no rules and no audit trail. Tests call this alongside resetBank(). */
export function resetRecurring(): void {
  rules = [];
  audit = [];
  seq = 0;
}

/**
 * Create a rule. Fail closed: without a named family member other than the chat itself, nothing is
 * created, because a rule is standing authority to move money without anyone reading the turn.
 */
export function createRule(input: CreateRuleInput, now: string): CreateRuleResult {
  const approvedBy = input.approval?.approvedBy.trim() ?? "";
  const approver = approvedBy.toLowerCase();
  if (!approver) return { ok: false, error: "A recurring payment needs a family member to approve it." };
  if (NOT_A_FAMILY.has(approver) || approver.startsWith("p_") || approver.startsWith("u_")) {
    return { ok: false, error: "Chat cannot set up a recurring payment. A family member has to approve it." };
  }
  if (!Number.isInteger(input.amountSen) || input.amountSen <= 0) {
    return { ok: false, error: "A recurring payment needs a whole positive amount." };
  }
  if (!Number.isInteger(input.maxRuns) || input.maxRuns < 1) {
    return { ok: false, error: "A recurring payment needs a finishing point." };
  }
  if (!listPayees().some((p) => p.id === input.payeeId)) {
    return { ok: false, error: "That payee is not in the saved list." };
  }

  seq += 1;
  const rule: StoredRule = {
    id: `rec_${seq}`,
    payeeId: input.payeeId,
    amountSen: input.amountSen,
    cadence: input.cadence,
    nextRunAt: input.nextRunAt,
    approvedBy,
    maxRuns: input.maxRuns,
    runs: 0,
    status: "active",
    stoppedReason: null,
  };
  rules.push(rule);
  audit.push({
    at: now,
    kind: "created",
    ruleId: rule.id,
    amountSen: rule.amountSen,
    verdict: "approved",
    reasonCode: "OK_FAMILY_APPROVAL",
    reason: `Approved by ${rule.approvedBy}.`,
    executed: false,
    ref: null,
  });
  return { ok: true, rule: { ...rule } };
}

/**
 * Run every rule whose time has come. Each run re-asks the policy engine — the rule's approval does
 * not exempt it from today's limits, balance or payee state. Anything but an allow stops the rule.
 */
export function runDue(now: string): DueRun[] {
  const results: DueRun[] = [];

  for (const rule of rules) {
    if (rule.status !== "active" || rule.nextRunAt > now) continue;

    const decision = gate({
      action: "transfer",
      amountSen: rule.amountSen,
      payeeId: rule.payeeId,
      // The payee and amount were saved with the family approval, not typed in this turn.
      provenance: "saved",
      now,
    });

    let executed = false;
    let ref: string | null = null;

    if (decision.verdict === "allow") {
      const payee = listPayees().find((p) => p.id === rule.payeeId);
      try {
        const execution = spendFrom(rule.amountSen, payee?.displayName ?? rule.payeeId, "family", now, {
          action: "transfer",
          payeeId: rule.payeeId,
        });
        executed = true;
        ref = execution.ref;
        rule.runs += 1;
        rule.nextRunAt = advance(rule.nextRunAt, rule.cadence);
        if (rule.runs >= rule.maxRuns) stop(rule, "MAX_RUNS");
      } catch {
        stop(rule, "BLOCKED");
      }
    } else {
      // confirm and hold both mean "no money today"; a rule that needs a human each time is not a rule.
      stop(rule, "BLOCKED");
    }

    audit.push({
      at: now,
      kind: "run",
      ruleId: rule.id,
      amountSen: rule.amountSen,
      verdict: decision.verdict,
      reasonCode: decision.reasonCode,
      reason: decision.reason,
      executed,
      ref,
    });

    results.push({ rule: { ...rule }, decision, executed, ref });
  }

  return results;
}

function stop(rule: StoredRule, reason: StopReason): void {
  rule.status = "stopped";
  rule.stoppedReason = reason;
}

/** Next due time, in UTC, stepping by the rule's cadence. */
function advance(from: string, cadence: Cadence): string {
  const d = new Date(from);
  if (cadence === "daily") d.setUTCDate(d.getUTCDate() + 1);
  else if (cadence === "weekly") d.setUTCDate(d.getUTCDate() + 7);
  else d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString();
}

/** Exposed so the UI and the docs can name the ceiling a rule is checked against. */
export const RECURRING_PER_TX_CAP_SEN = PER_TX_CAP_SEN;
