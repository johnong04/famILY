// The seed is the branch's one load-bearing fixture: the demo bills must exist, and the October
// numbers the deck quotes must not move by a single sen while they are added.

import { describe, expect, it } from "vitest";
import { getBank, listBills, listPayees, spendSummary } from "@/server/bank/store";

describe("the bills t3 adds", () => {
  it("gives Air Selangor its JomPAY biller code without changing the public payee shape", () => {
    const air = getBank().payees.find((p) => p.id === "b_air");
    expect(air?.jompayBillerCode).toBe("4200");

    // `listPayees` is what the frontend receives; the code is ours, like `relation`.
    expect(listPayees().find((p) => p.id === "b_air")).not.toHaveProperty("jompayBillerCode");
  });

  it("adds the November water bill pending at RM41.20, due 30 Nov", () => {
    const nov = getBank().bills.find((b) => b.id === "bill_air_nov");
    expect(nov).toMatchObject({
      biller: "Air Selangor",
      category: "utilities",
      amountSen: 4_120,
      previousAmountSen: 3_980,
      paid: false,
      dueAt: "2026-11-30T09:00:00.000Z",
      period: "2026-11",
    });
    expect(nov?.ref1?.replace(/\s/g, "")).toBe("3012774509");
    expect(nov?.address).toContain("12 Jalan SS2/24");
  });

  it("keeps October's paid water bill in history, with no transaction row", () => {
    const oct = getBank().history.find((b) => b.id === "bill_air_oct_paid");
    expect(oct).toMatchObject({ amountSen: 3_980, paid: true, paidAt: "2026-11-04T09:00:00.000Z", period: "2026-10" });
    expect(getBank().transactions.some((t) => t.amountSen === 3_980 && t.merchant === "Air Selangor")).toBe(false);
  });

  it("leaves every existing bill exactly where it was", () => {
    const bills = listBills();
    const air = bills.find((b) => b.id === "bill_air_oct");
    expect(air).toMatchObject({ amountSen: 5_800, previousAmountSen: 6_100, paid: false });

    // Only the one new bill joins the public list.
    expect(bills.map((b) => b.id).sort()).toEqual([
      "bill_air_nov",
      "bill_air_oct",
      "bill_tnb_oct",
      "bill_unifi_oct",
    ]);
  });
});

describe("no number on a slide moves", () => {
  it("keeps the October total at RM1025.00", () => {
    expect(spendSummary("month", "2026-10-21T09:00:00.000Z").totalSen).toBe(102_500);
  });

  it("keeps the utilities total and the seeded balance", () => {
    const summary = spendSummary("month", "2026-10-21T09:00:00.000Z");
    expect(summary.byCategory.find((c) => c.category === "utilities")?.totalSen).toBe(14_200);
    expect(getBank().accounts[0].balanceSen).toBe(482_000);
  });
});
