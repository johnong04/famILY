// POST /api/approvals/[id]/resolve — a family member answers a stopped payment.
//
// A yes is not an override: the intent goes back through the same policy engine and the same tool,
// now carrying the approval, and a block still wins. Every resolution is appended to the audit chain.

import type { Decision, Execution, ResolveResponse } from "@/server/contract";
import { find, publicApproval, resolveAs } from "@/server/approvals/store";
import { record } from "@/server/audit/log";
import { demoNow } from "@/server/bank/clock";
import { getBank } from "@/server/bank/store";
import * as payBill from "@/server/tools/pay_bill";
import * as transfer from "@/server/tools/transfer";
import { body, fail, json, pathParam } from "./http";

type Params = { params?: Promise<Record<string, string>> | Record<string, string> };

export async function POST(request: Request, context?: Params): Promise<Response> {
  const id = await pathParam(request, context, "id");
  const stored = find(id);
  if (!stored) return fail(404, "NOT_FOUND", "There is no approval with that id.");
  if (stored.status !== "pending") {
    return fail(409, "ALREADY_RESOLVED", `This approval was already ${stored.status}.`);
  }

  const input = await body(request);
  const answer = input?.decision;
  const by = input?.by;
  if (answer !== "approve" && answer !== "deny" && answer !== "call") {
    return fail(400, "BAD_REQUEST", 'decision must be "approve", "deny" or "call".');
  }
  if (typeof by !== "string" || !by.trim()) {
    return fail(400, "BAD_REQUEST", "Add the family member's name in `by`.");
  }

  const now = demoNow();
  const intent = stored.decision.intent;

  if (answer === "deny" || answer === "call") {
    resolveAs(stored, answer === "deny" ? "denied" : "call", by, now);
    record({
      at: now,
      kind: "approval",
      action: intent.action,
      amountSen: intent.amountSen,
      payeeId: intent.payeeId,
      verdict: answer === "deny" ? "denied" : "call",
      reasonCode: stored.decision.reasonCode,
      reason: `${by} chose to ${answer === "deny" ? "deny" : "call about"} this payment. Nothing was sent.`,
      executed: false,
      ref: null,
      intentId: intent.id,
    });
    return json<ResolveResponse>({ approval: publicApproval(stored) });
  }

  const outcome = execute(stored.decision, by, now);

  if (!outcome.execution) {
    // The gate refused it again even with the family's yes behind it. Nothing moved.
    resolveAs(stored, "denied", by, now);
    record({
      at: now,
      kind: "approval",
      action: intent.action,
      amountSen: intent.amountSen,
      payeeId: intent.payeeId,
      verdict: outcome.decision.verdict,
      reasonCode: outcome.decision.reasonCode,
      reason: `${by} approved it, but the payment was stopped again: ${outcome.decision.reason}`,
      executed: false,
      ref: null,
      intentId: intent.id,
    });
    return json<ResolveResponse>({ approval: publicApproval(stored) });
  }

  resolveAs(stored, "approved", by, now, outcome.execution);
  record({
    at: now,
    kind: "approval",
    action: intent.action,
    amountSen: intent.amountSen,
    payeeId: intent.payeeId,
    verdict: "approved",
    reasonCode: outcome.decision.reasonCode,
    reason: `${by} approved the payment.`,
    executed: true,
    ref: outcome.execution.ref,
    intentId: intent.id,
  });
  return json<ResolveResponse>({ approval: publicApproval(stored) });
}

interface Outcome {
  decision: Decision;
  execution: Execution | null;
}

/**
 * Re-run the intent through the tool that would have moved it, with the family approval attached.
 * The tool calls the policy engine again; the approval only lifts a confirm or a hold.
 */
function execute(decision: Decision, by: string, now: string): Outcome {
  const intent = decision.intent;
  const familyApproval = { approvedBy: by.trim() };

  if (intent.action === "transfer" && intent.payeeId && intent.amountSen !== null) {
    const r = transfer.run({
      intentId: intent.id,
      payeeId: intent.payeeId,
      amountSen: intent.amountSen,
      provenance: intent.provenance,
      familyApproval,
      now,
    });
    return { decision: r.decision ?? decision, execution: r.data?.execution ?? null };
  }

  if (intent.action === "pay_bill") {
    const billId = billIdFor(decision);
    if (billId) {
      const r = payBill.run({ billId, provenance: intent.provenance, familyApproval, now });
      return { decision: r.decision ?? decision, execution: r.data?.execution ?? null };
    }
  }

  return { decision, execution: null };
}

/** The agent records the bill in the intent's note; the contract's Intent has no billId field. */
function billIdFor(decision: Decision): string | null {
  const fromNote = /^bill (.+)$/.exec(decision.intent.note ?? "")?.[1];
  if (fromNote && getBank().bills.some((b) => b.id === fromNote && !b.paid)) return fromNote;
  return null;
}
