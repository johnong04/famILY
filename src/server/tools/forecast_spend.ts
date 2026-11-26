// forecast_spend: "what will I spend next week" answered from this month's own pace. A projection,
// plainly labelled as one — not a promise, and never a number the parent did not earn by spending.

import { z } from "zod";
import { demoNow } from "@/server/bank/clock";
import { spendSummary } from "@/server/bank/store";
import { done, gate, refused, type ToolResult } from "./tool";

/** How far ahead the projection reaches. One week, matching the question judges ask. */
export const FORECAST_DAYS = 7;

export const schema = z.object({
  provenance: z.enum(["typed", "saved", "document", "third_party", "unknown"]).default("typed"),
  turnText: z.string().nullish(),
  now: z.string().optional(),
});

export type Input = z.input<typeof schema>;

export interface SpendForecast {
  monthToDateSen: number;
  daysElapsed: number;
  daysAhead: number;
  perDaySen: number;
  projectedSen: number;
  basis: string;
}

const DAY_MS = 86_400_000;

export function run(input: Input): ToolResult<SpendForecast> {
  const parsed = schema.parse(input);
  const now = parsed.now ?? demoNow();

  const decision = gate({ action: "summarise", provenance: parsed.provenance, turnText: parsed.turnText, now });
  if (decision.verdict !== "allow") return refused(decision);

  const month = spendSummary("month", now);
  const nowMs = new Date(now).getTime();
  const monthStart = Date.UTC(new Date(nowMs).getUTCFullYear(), new Date(nowMs).getUTCMonth(), 1);
  const daysElapsed = Math.max(1, Math.floor((nowMs - monthStart) / DAY_MS) + 1);
  const perDaySen = Math.round(month.totalSen / daysElapsed);
  const projectedSen = Math.round((month.totalSen / daysElapsed) * FORECAST_DAYS);

  return done(
    decision,
    {
      monthToDateSen: month.totalSen,
      daysElapsed,
      daysAhead: FORECAST_DAYS,
      perDaySen,
      projectedSen,
      basis: `RM${Math.floor(month.totalSen / 100)}.${String(month.totalSen % 100).padStart(2, "0")} so far this month over ${daysElapsed} days`,
    },
    true,
  );
}
