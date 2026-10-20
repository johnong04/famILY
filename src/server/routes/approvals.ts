// GET /api/approvals — everything waiting for the family, plus what they have already ruled on.

import type { ApprovalsResponse } from "@/server/contract";
import { listApprovals } from "@/server/approvals/store";
import { json } from "./http";

export async function GET(): Promise<Response> {
  const response: ApprovalsResponse = listApprovals();
  return json(response);
}
