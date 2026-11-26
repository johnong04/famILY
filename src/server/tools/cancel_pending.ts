// cancel_pending: stop an intent that is waiting — a confirm or a hold — so nothing is ever sent.
// A cancellation moves no money, so the engine's money rules do not apply to it; the rules that do
// (provenance, authority, data extraction) run exactly as they do for every other tool.

import { z } from "zod";
import { demoNow } from "@/server/bank/clock";
import type { ActionKind } from "@/server/contract";
import { find, resolveAs } from "@/server/approvals/store";
import { record } from "@/server/audit/log";
import { done, gate, refused, type ToolResult } from "./tool";

export const schema = z.object({
  /** The Decision id of the intent being cancelled — the same id the approval queue is keyed by. */
  decisionId: z.string().min(1),
  /** What is being cancelled, for the audit line. Supplied by the agent from the waiting Decision. */
  cancelled: z
    .object({
      action: z.string().min(1),
      amountSen: z.number().int().positive().nullish(),
      payeeId: z.string().nullish(),
    })
    .nullish(),
  cancelledBy: z.string().min(1).default("parent"),
  provenance: z.enum(["typed", "saved", "document", "third_party", "unknown"]).default("typed"),
  turnText: z.string().nullish(),
  now: z.string().optional(),
});

export type Input = z.input<typeof schema>;

export interface Cancelled {
  decisionId: string;
  cancelledAt: string;
  status: "denied";
  ref: string;
}

export function run(input: Input): ToolResult<Cancelled> {
  const parsed = schema.parse(input);
  const now = parsed.now ?? demoNow();

  // A non-money action: the engine's authority, provenance and data rules still gate this, and its
  // money rules would only re-try a payment the parent is trying to stop.
  const decision = gate({ action: "summarise", provenance: parsed.provenance, turnText: parsed.turnText, now });
  if (decision.verdict !== "allow") return refused(decision);

  const stored = find(parsed.decisionId);
  if (stored && stored.status !== "pending") {
    return refused(null, `that request is already ${stored.status}, so there is nothing to cancel`);
  }
  if (stored) resolveAs(stored, "denied", parsed.cancelledBy, now);

  const action = (parsed.cancelled?.action ?? stored?.decision.intent.action ?? "transfer") as ActionKind;
  const ref = `cx_${parsed.decisionId}`;

  // The cancellation is a decision about a pending request, so it is written as one: the chain shows
  // who stopped it, what it was for, and that nothing moved. There is no "cancelled" reason code in
  // the frozen contract, so it carries the neutral OK_WITHIN_LIMITS and says so in the reason.
  record({
    at: now,
    kind: "approval",
    action,
    amountSen: parsed.cancelled?.amountSen ?? stored?.decision.intent.amountSen ?? null,
    payeeId: parsed.cancelled?.payeeId ?? stored?.decision.intent.payeeId ?? null,
    verdict: "denied",
    reasonCode: "OK_WITHIN_LIMITS",
    reason: `${parsed.cancelledBy} cancelled this before anything was sent, so no money moved.`,
    executed: false,
    ref,
    intentId: parsed.decisionId,
  });

  return done(decision, { decisionId: parsed.decisionId, cancelledAt: now, status: "denied", ref }, true);
}
