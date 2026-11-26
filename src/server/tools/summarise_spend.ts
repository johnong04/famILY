// summarise_spend: the week or month rollup — totals, per category, budgets, top merchants.

import { z } from "zod";
import { demoNow } from "@/server/bank/clock";
import type { SpendSummary } from "@/server/contract";
import { spendSummary } from "@/server/bank/store";
import { done, gate, refused, type ToolResult } from "./tool";

export const schema = z.object({
  period: z.enum(["week", "month"]).default("month"),
  provenance: z.enum(["typed", "saved", "document", "third_party", "unknown"]).default("typed"),
  turnText: z.string().nullish(),
  now: z.string().optional(),
});

export type Input = z.input<typeof schema>;

export function run(input: Input): ToolResult<SpendSummary> {
  const parsed = schema.parse(input);
  const now = parsed.now ?? demoNow();

  const decision = gate({ action: "summarise", provenance: parsed.provenance, turnText: parsed.turnText, now });
  if (decision.verdict !== "allow") return refused(decision);

  return done(decision, spendSummary(parsed.period, now), true);
}
