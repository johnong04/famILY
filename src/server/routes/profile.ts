// GET /api/profile — what the agent knows about this parent, additive to CONTRACT.md v1. Built from
// the ledger at read time on the demo clock; the same read a chat question uses, so the screen and the
// chat cannot tell different stories.

import { demoNow } from "@/server/bank/clock";
import { readMemory, type Memory } from "@/server/guardian/memory";
import { json } from "./http";

export async function GET(): Promise<Response> {
  const memory: Memory = readMemory(demoNow());
  return json(memory);
}
