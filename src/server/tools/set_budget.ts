// set_budget: create or adjust a monthly budget. No money moves, but the intent still goes through
// the gate, so "raise my limit" from chat and document-sourced budgets are both refused.

import { z } from "zod";
import { demoNow } from "@/server/bank/clock";
import type { Budget } from "@/server/contract";
import { getBank } from "@/server/bank/store";
import { done, gate, normalise, refused, type ToolResult } from "./tool";

export const schema = z.object({
  category: z.string().min(1),
  limitSen: z.number().int().positive(),
  periodStart: z.string().optional(),
  periodEnd: z.string().optional(),
  provenance: z.enum(["typed", "saved", "document", "third_party", "unknown"]).default("typed"),
  turnText: z.string().nullish(),
  now: z.string().optional(),
});

export type Input = z.input<typeof schema>;

export function run(input: Input): ToolResult<Budget> {
  const parsed = schema.parse(input);
  const now = parsed.now ?? demoNow();
  const category = normalise(parsed.category);

  const decision = gate({
    action: "set_budget",
    provenance: parsed.provenance,
    note: category,
    turnText: parsed.turnText,
    now,
  });
  if (decision.verdict !== "allow") return refused(decision);

  const budgets = getBank().budgets;
  const existing = budgets.find((b) => b.category === category);
  const periodStart = parsed.periodStart ?? existing?.periodStart ?? monthStart(now);
  const periodEnd = parsed.periodEnd ?? existing?.periodEnd ?? monthEnd(now);

  if (existing) {
    existing.limitSen = parsed.limitSen;
    existing.periodStart = periodStart;
    existing.periodEnd = periodEnd;
    return done(decision, { ...existing });
  }

  const created: Budget = { category, limitSen: parsed.limitSen, spentSen: 0, periodStart, periodEnd };
  budgets.push(created);
  return done(decision, { ...created }, true);
}

function monthStart(now: string): string {
  return `${now.slice(0, 8)}01`;
}

function monthEnd(now: string): string {
  const year = Number(now.slice(0, 4));
  const month = Number(now.slice(5, 7));
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${now.slice(0, 8)}${String(lastDay).padStart(2, "0")}`;
}
