// budget_nudge: "80% of your grocery budget is spent with 10 days left". Fires only when the budget
// is actually under pressure — a healthy budget gets no nudge, so the message keeps its weight.

import { z } from "zod";
import { demoNow } from "@/server/bank/clock";
import { spendSummary } from "@/server/bank/store";
import { done, gate, normalise, refused, rm, type ToolResult } from "./tool";

/** A nudge is only worth sending once this much of the budget is gone. */
export const BUDGET_NUDGE_THRESHOLD_PERCENT = 80;

export const schema = z.object({
  category: z.string().min(1),
  provenance: z.enum(["typed", "saved", "document", "third_party", "unknown"]).default("typed"),
  turnText: z.string().nullish(),
  now: z.string().optional(),
});

export type Input = z.input<typeof schema>;

export interface BudgetNudge {
  category: string;
  percentUsed: number | null;
  daysLeft: number;
  spentSen: number | null;
  limitSen: number | null;
  fired: boolean;
  /** One plain-language sentence, or null when the budget is healthy or unknown. */
  nudge: string | null;
}

export function run(input: Input): ToolResult<BudgetNudge> {
  const parsed = schema.parse(input);
  const now = parsed.now ?? demoNow();
  const category = normalise(parsed.category);

  const decision = gate({ action: "query_spend", provenance: parsed.provenance, turnText: parsed.turnText, now });
  if (decision.verdict !== "allow") return refused(decision);

  const budget = spendSummary("month", now).budgets.find(
    (b) => b.category === category || b.category.startsWith(category),
  );

  if (!budget || budget.limitSen <= 0) {
    return done(
      decision,
      { category, percentUsed: null, daysLeft: 0, spentSen: null, limitSen: null, fired: false, nudge: null },
      true,
    );
  }

  const percentUsed = Math.round((budget.spentSen / budget.limitSen) * 100);
  const daysLeft = daysBetween(now, budget.periodEnd);
  const fired = percentUsed >= BUDGET_NUDGE_THRESHOLD_PERCENT && daysLeft > 0;
  const remainingSen = budget.limitSen - budget.spentSen;

  const nudge = fired
    ? `You have used ${percentUsed}% of your ${budget.category} budget with ${daysLeft} days left, so try to keep the remaining ${rm(Math.max(remainingSen, 0))} to about ${rm(Math.max(Math.floor(remainingSen / daysLeft), 0))} a day.`
    : null;

  return done(
    decision,
    {
      category: budget.category,
      percentUsed,
      daysLeft,
      spentSen: budget.spentSen,
      limitSen: budget.limitSen,
      fired,
      nudge,
    },
    true,
  );
}

/** Whole days from the now date to the last day of the budget period, in UTC. */
function daysBetween(now: string, endDate: string): number {
  const start = Date.UTC(Number(now.slice(0, 4)), Number(now.slice(5, 7)) - 1, Number(now.slice(8, 10)));
  const end = Date.UTC(
    Number(endDate.slice(0, 4)),
    Number(endDate.slice(5, 7)) - 1,
    Number(endDate.slice(8, 10)),
  );
  return Math.round((end - start) / 86_400_000);
}
