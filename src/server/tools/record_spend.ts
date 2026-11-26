// record_spend: write down money already spent. No debit — the purchase already happened. Typed
// provenance only, so a document cannot inflate a budget.

import { z } from "zod";
import { demoNow } from "@/server/bank/clock";
import { getBank } from "@/server/bank/store";
import { done, gate, nextRef, refused, type ToolResult } from "./tool";

export const schema = z.object({
  merchant: z.string().min(1),
  category: z.string().min(1),
  amountSen: z.number().int().positive(),
  /** When it was spent. Defaults to now. */
  at: z.string().optional(),
  provenance: z.enum(["typed", "saved", "document", "third_party", "unknown"]).default("typed"),
  turnText: z.string().nullish(),
  now: z.string().optional(),
});

export type Input = z.input<typeof schema>;

export interface RecordedSpend {
  transactionId: string;
  merchant: string;
  category: string;
  amountSen: number;
  at: string;
}

export function run(input: Input): ToolResult<RecordedSpend> {
  const parsed = schema.parse(input);
  const now = parsed.now ?? demoNow();
  const at = parsed.at ?? now;

  const decision = gate({
    action: "record_spend",
    amountSen: parsed.amountSen,
    provenance: parsed.provenance,
    note: parsed.merchant,
    turnText: parsed.turnText,
    now,
  });
  if (decision.verdict !== "allow") return refused(decision);

  const transactionId = nextRef("tx");
  // ponytail: budget spentSen is derived from the transaction log by spendSummary, so it is not
  // patched here. Persist budgets to disk and this stays the same.
  getBank().transactions.push({
    id: transactionId,
    at,
    merchant: parsed.merchant,
    category: parsed.category,
    amountSen: parsed.amountSen,
  });

  return done(
    decision,
    { transactionId, merchant: parsed.merchant, category: parsed.category, amountSen: parsed.amountSen, at },
    true,
  );
}
