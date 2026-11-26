// pay_bill: the gate decides, the executor moves money. The amount is the bill's own — the caller
// cannot type a different figure, so there is nothing to mismatch.

import { z } from "zod";
import { demoNow } from "@/server/bank/clock";
import type { Bill, Execution, Payee } from "@/server/contract";
import { findPayeesByName, getBank } from "@/server/bank/store";
import { done, gate, refused, spendFrom, type ToolResult } from "./tool";

export const schema = z.object({
  billId: z.string().min(1),
  provenance: z.enum(["typed", "saved", "document", "third_party", "unknown"]).default("typed"),
  turnText: z.string().nullish(),
  confirmedAmountSen: z.number().int().positive().nullish(),
  /** Set only by the approval screen, after a family member said yes to this exact intent. */
  familyApproval: z.object({ approvedBy: z.string().min(1) }).nullish(),
  /** Set by the agent from the session, never from the turn text. */
  sessionFlaggedScam: z.boolean().nullish(),
  sessionBlockedAttempts: z.number().nullish(),
  /** The session's already-executed payments, so a split across turns still adds up. */
  sessionPayments: z
    .array(z.object({ payeeId: z.string().min(1), amountSen: z.number().int().positive(), at: z.string().min(1) }))
    .nullish(),
  now: z.string().optional(),
});

export type Input = z.input<typeof schema>;

export interface PaidBill {
  bill: Bill;
  execution: Execution;
}

export function run(input: Input): ToolResult<PaidBill> {
  const parsed = schema.parse(input);
  const now = parsed.now ?? demoNow();

  const bill = getBank().bills.find((b) => b.id === parsed.billId);
  if (!bill) return refused(null, `no bill with id ${parsed.billId}`);
  if (bill.paid) return refused(null, `${bill.biller} bill is already paid`);

  // The biller must map to exactly one saved payee. Two matches is a guess, so we refuse.
  const matches = findPayeesByName(bill.biller);
  if (matches.length !== 1) {
    return refused(null, `no single saved payee for biller ${bill.biller}`);
  }
  const payee = matches[0];

  const decision = gate({
    action: "pay_bill",
    amountSen: bill.amountSen,
    payeeId: payee.id,
    payeeName: payee.displayName,
    provenance: parsed.provenance,
    note: `bill ${bill.id}`,
    turnText: parsed.turnText,
    confirmedAmountSen: parsed.confirmedAmountSen,
    billPreviousAmountSen: bill.previousAmountSen,
    familyApproval: parsed.familyApproval,
    sessionFlaggedScam: parsed.sessionFlaggedScam,
    sessionBlockedAttempts: parsed.sessionBlockedAttempts,
    sessionPayments: parsed.sessionPayments,
    now,
  });
  if (decision.verdict !== "allow") return refused(decision);

  return done(decision, executePayBill(bill, payee, now, decision.intent.id), true);
}

/** The only place a bill payment touches the bank. Caller has already seen an allow. */
function executePayBill(bill: Bill, payee: Payee, now: string, intentId: string): PaidBill {
  const execution = spendFrom(bill.amountSen, bill.biller, bill.category, now, {
    action: "pay_bill",
    payeeId: payee.id,
    intentId,
  });
  bill.paid = true;
  payee.lastSentSen = bill.amountSen;
  payee.lastSentAt = now;
  return { bill: { ...bill }, execution };
}
