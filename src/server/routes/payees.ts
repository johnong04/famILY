// GET /api/payees — the saved list the parent may send to. Contract shape only; no relation words.

import type { PayeesResponse } from "@/server/contract";
import { listPayees } from "@/server/bank/store";
import { json } from "./http";

export async function GET(): Promise<Response> {
  const response: PayeesResponse = { payees: listPayees() };
  return json(response);
}
