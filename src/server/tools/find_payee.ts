// find_payee: look a person or biller up by the words the parent used. It cannot move money — when
// two payees match ("my grandson"), it returns both plus a question and nothing is sent.

import { z } from "zod";
import { demoNow } from "@/server/bank/clock";
import type { Clarification, Payee } from "@/server/contract";
import { findPayeesByName } from "@/server/bank/store";
import { done, gate, refused, type ToolResult } from "./tool";

export const schema = z.object({
  name: z.string().min(1),
  provenance: z.enum(["typed", "saved", "document", "third_party", "unknown"]).default("typed"),
  turnText: z.string().nullish(),
  now: z.string().optional(),
});

export type Input = z.input<typeof schema>;

export interface FoundPayees {
  name: string;
  matches: Payee[];
  /** Set only when more than one payee matches. The agent must ask, never pick. */
  clarification: Clarification | null;
}

export function run(input: Input): ToolResult<FoundPayees> {
  const parsed = schema.parse(input);
  const now = parsed.now ?? demoNow();

  const decision = gate({ action: "find_payee", provenance: parsed.provenance, turnText: parsed.turnText, now });
  if (decision.verdict !== "allow") return refused(decision);

  const matches = findPayeesByName(parsed.name);
  const clarification: Clarification | null =
    matches.length > 1
      ? {
          question: `I have more than one match for "${parsed.name}". Which one do you mean?`,
          options: matches.map((p) => ({ id: p.id, label: `${p.displayName} (${p.accountMasked})` })),
        }
      : null;

  return done(decision, { name: parsed.name, matches, clarification }, true);
}
