// GET /api/spend?period=month|week — totals straight from the bank's transactions and budgets.

import type { SpendSummary } from "@/server/contract";
import { demoNow } from "@/server/bank/clock";
import { spendSummary } from "@/server/bank/store";
import { fail, json, query } from "./http";

/** The contract's summary plus the demo clock it was computed at. Additive: no contract field moves. */
export type SpendResponse = SpendSummary & { asOf: string };

export async function GET(request: Request): Promise<Response> {
  const raw = query(request, "period") ?? "month";
  if (raw !== "month" && raw !== "week") {
    return fail(400, "BAD_REQUEST", 'period must be "month" or "week".');
  }
  const asOf = demoNow();
  const response: SpendResponse = { ...spendSummary(raw, asOf), asOf };
  return json(response);
}
