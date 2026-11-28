// GET /api/digest — the weekly digest, additive to CONTRACT.md v1. The clock is the demo clock, so
// the answer matches the world the family screen is showing, never the machine's date.

import { demoNow } from "@/server/bank/clock";
import { buildDigest, type Digest } from "@/server/digest/weekly";
import { json } from "./http";

export async function GET(): Promise<Response> {
  const digest: Digest = buildDigest(demoNow());
  return json(digest);
}
