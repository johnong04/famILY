// GET /api/approvals — everything waiting for the family, plus what they have already ruled on.

import type { ApprovalsResponse } from "@/server/contract";
import { listApprovals } from "@/server/approvals/store";
import { demoNow } from "@/server/bank/clock";
import { json } from "./http";

/** The contract's two lists plus the demo clock the family view should count from. Additive. */
export type ApprovalsWithClock = ApprovalsResponse & { asOf: string };

export async function GET(): Promise<Response> {
  const response: ApprovalsWithClock = { ...listApprovals(), asOf: demoNow() };
  return json(response);
}
