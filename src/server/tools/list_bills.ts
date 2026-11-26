// list_bills: the three October bills, soonest due first. Read-only.

import { z } from "zod";
import { demoNow } from "@/server/bank/clock";
import type { Bill } from "@/server/contract";
import { listBills } from "@/server/bank/store";
import { done, gate, refused, type ToolResult } from "./tool";

export const schema = z.object({
  unpaidOnly: z.boolean().default(false),
  provenance: z.enum(["typed", "saved", "document", "third_party", "unknown"]).default("typed"),
  turnText: z.string().nullish(),
  now: z.string().optional(),
});

export type Input = z.input<typeof schema>;

export function run(input: Input): ToolResult<Bill[]> {
  const parsed = schema.parse(input);
  const now = parsed.now ?? demoNow();

  const decision = gate({ action: "list_bills", provenance: parsed.provenance, turnText: parsed.turnText, now });
  if (decision.verdict !== "allow") return refused(decision);

  const bills = listBills().filter((b) => !parsed.unpaidOnly || !b.paid);
  return done(decision, bills, true);
}
