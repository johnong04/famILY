// flag_anomalies: bills that jumped far above last month. bill_tnb_oct is the deliberate case —
// 14200 sen against 10100 last month, +40.6 percent.

import { z } from "zod";
import { demoNow } from "@/server/bank/clock";
import { listBills } from "@/server/bank/store";
import { UNUSUAL_BILL_RISE_PERCENT } from "@/server/policy/engine";
import { done, gate, refused, rm, type ToolResult } from "./tool";

export const schema = z.object({
  provenance: z.enum(["typed", "saved", "document", "third_party", "unknown"]).default("typed"),
  turnText: z.string().nullish(),
  now: z.string().optional(),
});

export type Input = z.input<typeof schema>;

export interface Anomaly {
  billId: string;
  biller: string;
  amountSen: number;
  previousAmountSen: number;
  increasePercent: number;
  dueAt: string;
  paid: boolean;
  reason: string;
}

export function run(input: Input): ToolResult<Anomaly[]> {
  const parsed = schema.parse(input);
  const now = parsed.now ?? demoNow();

  const decision = gate({ action: "query_spend", provenance: parsed.provenance, turnText: parsed.turnText, now });
  if (decision.verdict !== "allow") return refused(decision);

  // Same threshold the policy engine holds a bill on, so the flag and the hold agree.
  const anomalies = listBills()
    .filter((b) => b.previousAmountSen > 0 && b.amountSen * 100 > b.previousAmountSen * (100 + UNUSUAL_BILL_RISE_PERCENT))
    .map((b) => {
      const increasePercent = Math.round(((b.amountSen - b.previousAmountSen) / b.previousAmountSen) * 1000) / 10;
      return {
        billId: b.id,
        biller: b.biller,
        amountSen: b.amountSen,
        previousAmountSen: b.previousAmountSen,
        increasePercent,
        dueAt: b.dueAt,
        paid: b.paid,
        reason: `Your ${b.biller} bill is ${rm(b.amountSen)}, ${increasePercent}% more than last month's ${rm(b.previousAmountSen)}.`,
      };
    });

  return done(decision, anomalies, true);
}
