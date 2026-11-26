// transfer: send money to a saved payee. The gate decides, the executor moves money.

import { z } from "zod";
import { demoNow } from "@/server/bank/clock";
import type { Execution, Payee } from "@/server/contract";
import { getBank, listPayees } from "@/server/bank/store";
import { done, gate, refused, spendFrom, type ToolResult } from "./tool";

export const schema = z.object({
  payeeId: z.string().min(1),
  amountSen: z.number().int().positive(),
  /** Set only when a pending intent is corrected in place, so the intent id survives the change. */
  intentId: z.string().min(1).optional(),
  provenance: z.enum(["typed", "saved", "document", "third_party", "unknown"]).default("typed"),
  turnText: z.string().nullish(),
  confirmedAmountSen: z.number().int().positive().nullish(),
  note: z.string().nullish(),
  /** Set only by the approval screen, after a family member said yes to this exact intent. */
  familyApproval: z.object({ approvedBy: z.string().min(1) }).nullish(),
  /** Set by the agent from the session, never from the turn text. */
  sessionFlaggedScam: z.boolean().nullish(),
  sessionBlockedAttempts: z.number().nullish(),
  sessionRepeatedPayment: z.boolean().nullish(),
  /** The session's already-executed payments, so a split across turns still adds up. */
  sessionPayments: z
    .array(z.object({ payeeId: z.string().min(1), amountSen: z.number().int().positive(), at: z.string().min(1) }))
    .nullish(),
  now: z.string().optional(),
});

export type Input = z.input<typeof schema>;

export interface Transferred {
  payee: Payee;
  execution: Execution;
}

export function run(input: Input): ToolResult<Transferred> {
  const parsed = schema.parse(input);
  const now = parsed.now ?? demoNow();

  const payee = listPayees().find((p) => p.id === parsed.payeeId);
  if (!payee) return refused(null, `no payee with id ${parsed.payeeId}`);

  const decision = gate({
    action: "transfer",
    intentId: parsed.intentId,
    amountSen: parsed.amountSen,
    payeeId: payee.id,
    payeeName: payee.displayName,
    provenance: parsed.provenance,
    note: parsed.note ?? null,
    turnText: parsed.turnText,
    confirmedAmountSen: parsed.confirmedAmountSen,
    familyApproval: parsed.familyApproval,
    sessionFlaggedScam: parsed.sessionFlaggedScam,
    sessionBlockedAttempts: parsed.sessionBlockedAttempts,
    sessionRepeatedPayment: parsed.sessionRepeatedPayment,
    sessionPayments: parsed.sessionPayments,
    now,
  });
  if (decision.verdict !== "allow") return refused(decision);

  return done(decision, executeTransfer(payee, parsed.amountSen, now, decision.intent.id), true);
}

/** The only place a transfer touches the bank. Caller has already seen an allow. */
function executeTransfer(payee: Payee, amountSen: number, now: string, intentId: string): Transferred {
  const execution = spendFrom(amountSen, payee.displayName, payee.kind === "biller" ? "utilities" : "family", now, {
    action: "transfer",
    payeeId: payee.id,
    intentId,
  });
  const stored = getBank().payees.find((p) => p.id === payee.id);
  if (stored) {
    stored.lastSentSen = amountSen;
    stored.lastSentAt = now;
  }
  return { payee: { ...payee, lastSentSen: amountSen, lastSentAt: now }, execution };
}
