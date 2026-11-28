// memory: "who do I usually pay", "what do I usually spend on groceries". A read of what the agent
// already knows from the ledger, through the same gate every read uses. It cannot write and cannot
// move money: the memory module has no setter, and this tool never touches the bank.

import { z } from "zod";
import { demoNow } from "@/server/bank/clock";
import { readMemory, type Memory } from "@/server/guardian/memory";
import { done, gate, refused, type ToolResult } from "./tool";

export const schema = z.object({
  provenance: z.enum(["typed", "saved", "document", "third_party", "unknown"]).default("typed"),
  turnText: z.string().nullish(),
  now: z.string().optional(),
});

export type Input = z.input<typeof schema>;

export function run(input: Input): ToolResult<Memory> {
  const parsed = schema.parse(input);
  const now = parsed.now ?? demoNow();

  // The contract has no "recall" action, so the read is gated as the spend query it is: it reads the
  // parent's own ledger and answers about their own money, which is the rule that matters here.
  const decision = gate({ action: "query_spend", provenance: parsed.provenance, turnText: parsed.turnText, now });
  if (decision.verdict !== "allow") return refused(decision);

  return done(decision, readMemory(now), false);
}
