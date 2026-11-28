// The budget bar's "days left" is the one number its reader acts on, so the rule it uses is pinned
// here against the real /api/spend payload rather than against a made-up pair of dates. There is no
// DOM environment in this suite, so the component's arithmetic is tested where it lives.

import { describe, expect, it } from "vitest";
import { daysLeftFor } from "@/lib/format";
import { GET as getSpend } from "@/server/routes/spend";
import type { SpendSummary } from "@/server/contract";

async function month(): Promise<SpendSummary & { asOf: string }> {
  return (await (await getSpend(new Request("http://localhost/api/spend?period=month"))).json()) as SpendSummary & {
    asOf: string;
  };
}

describe("the grocery budget bar", () => {
  it("reads 10 days left on the seeded October world, as the chat does", async () => {
    const body = await month();
    const groceries = body.budgets.find((b) => b.category === "groceries")!;

    expect(daysLeftFor(groceries.periodEnd, body.asOf)).toBe(10);
  });

  it("counts down as the demo clock moves, and never reads below zero", async () => {
    const body = await month();
    const end = body.budgets.find((b) => b.category === "groceries")!.periodEnd;

    expect(daysLeftFor(end, "2026-10-24T23:30:00.000Z")).toBe(7);
    expect(daysLeftFor(end, "2026-11-05T09:00:00.000Z")).toBe(0);
  });
});
