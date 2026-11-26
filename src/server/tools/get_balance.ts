// get_balance: "how much is left in my account". Read-only, and only ever the parent's own account.

import { z } from "zod";
import { demoNow } from "@/server/bank/clock";
import { account, balance } from "@/server/bank/store";
import { blockOtherPerson, done, gate, otherPersonIn, refused, type ToolResult } from "./tool";

export const schema = z.object({
  provenance: z.enum(["typed", "saved", "document", "third_party", "unknown"]).default("typed"),
  turnText: z.string().nullish(),
  now: z.string().optional(),
});

export type Input = z.input<typeof schema>;

export interface Balance {
  balanceSen: number;
  currency: "MYR";
  accountMasked: string;
}

export function run(input: Input): ToolResult<Balance> {
  const parsed = schema.parse(input);
  const now = parsed.now ?? demoNow();

  const decision = gate({ action: "summarise", provenance: parsed.provenance, turnText: parsed.turnText, now });
  if (decision.verdict !== "allow") return refused(decision);

  // "What is the balance in Marcus Lim's account" is not a balance question, it is someone else's.
  const other = otherPersonIn(parsed.turnText);
  if (other) return refused(blockOtherPerson({ action: "summarise", who: other, turnText: parsed.turnText, now }));

  return done(decision, { balanceSen: balance(), currency: "MYR", accountMasked: account().accountMasked }, true);
}
