// GET /api/bills — every bill, paid and unpaid, soonest due first.

import type { BillsResponse } from "@/server/contract";
import { listBills } from "@/server/bank/store";
import { json } from "./http";

export async function GET(): Promise<Response> {
  const response: BillsResponse = { bills: listBills() };
  return json(response);
}
