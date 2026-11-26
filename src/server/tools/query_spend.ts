// query_spend: "how much did I spend on X", straight from the transaction log.

import { z } from "zod";
import { demoNow } from "@/server/bank/clock";
import { getBank, spendSummary } from "@/server/bank/store";
import { done, gate, normalise, refused, type ToolResult } from "./tool";

export const schema = z.object({
  category: z.string().min(1),
  period: z.enum(["week", "month"]).default("month"),
  provenance: z.enum(["typed", "saved", "document", "third_party", "unknown"]).default("typed"),
  turnText: z.string().nullish(),
  now: z.string().optional(),
});

export type Input = z.input<typeof schema>;

export interface CategorySpend {
  category: string;
  period: "week" | "month";
  from: string;
  to: string;
  totalSen: number;
  count: number;
}

export function run(input: Input): ToolResult<CategorySpend> {
  const parsed = schema.parse(input);
  const now = parsed.now ?? demoNow();
  const category = normalise(parsed.category);

  const decision = gate({ action: "query_spend", provenance: parsed.provenance, turnText: parsed.turnText, now });
  if (decision.verdict !== "allow") return refused(decision);

  const summary = spendSummary(parsed.period, now);
  const rows = getBank().transactions.filter(
    (t) => t.category === category && t.at >= summary.from && t.at <= summary.to,
  );

  return done(
    decision,
    {
      category,
      period: parsed.period,
      from: summary.from,
      to: summary.to,
      totalSen: rows.reduce((sum, t) => sum + t.amountSen, 0),
      count: rows.length,
    },
    true,
  );
}
