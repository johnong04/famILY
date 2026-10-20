// GET /api/spend?period=month|week — totals straight from the bank's transactions and budgets.

import type { SpendSummary } from "@/server/contract";
import { spendSummary } from "@/server/bank/store";
import { fail, json, query } from "./http";

export async function GET(request: Request): Promise<Response> {
  const raw = query(request, "period") ?? "month";
  if (raw !== "month" && raw !== "week") {
    return fail(400, "BAD_REQUEST", 'period must be "month" or "week".');
  }
  const response: SpendSummary = spendSummary(raw);
  return json(response);
}
