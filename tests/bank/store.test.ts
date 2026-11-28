import { beforeEach, describe, expect, it } from "vitest";
import {
  balance,
  debit,
  findPayeesByName,
  getBank,
  listBills,
  listPayees,
  resetBank,
  spendSummary,
} from "@/server/bank/store";

beforeEach(() => resetBank());

describe("seed consistency", () => {
  it("has 21 October transactions, inside the 18 to 24 the contract asks for", () => {
    expect(getBank().transactions).toHaveLength(21);
  });

  it("every budget spentSen equals the transactions in that category, to the sen", () => {
    const { budgets, transactions } = getBank();
    expect(budgets).toHaveLength(4);
    for (const budget of budgets) {
      const spent = transactions
        .filter((t) => t.category === budget.category)
        .reduce((sum, t) => sum + t.amountSen, 0);
      expect(spent, budget.category).toBe(budget.spentSen);
    }
  });

  it("seeds the frozen fixture values", () => {
    const { users, accounts, bills } = getBank();
    expect(users[0].name).toBe("Aminah binti Hassan");
    expect(accounts[0].accountMasked).toBe("****4412");
    expect(accounts[0].balanceSen).toBe(482_000);

    const tnb = bills.find((b) => b.id === "bill_tnb_oct");
    expect(tnb).toMatchObject({
      biller: "TNB",
      category: "utilities",
      amountSen: 14_200,
      previousAmountSen: 10_100,
      paid: false,
    });
  });
});

describe("findPayeesByName", () => {
  it("returns both grandsons for 'grandson', so the agent has to ask which", () => {
    const matches = findPayeesByName("grandson");
    expect(matches.map((p) => p.id).sort()).toEqual(["p_ethan", "p_marcus"]);
  });

  it("returns one for a first name and one for a biller nickname", () => {
    expect(findPayeesByName("Ethan").map((p) => p.id)).toEqual(["p_ethan"]);
    expect(findPayeesByName("tnb").map((p) => p.id)).toEqual(["b_tnb"]);
    expect(findPayeesByName("tenaga nasional").map((p) => p.id)).toEqual(["b_tnb"]);
  });

  it("returns nothing for an empty or unknown name", () => {
    expect(findPayeesByName("")).toEqual([]);
    expect(findPayeesByName("   ")).toEqual([]);
    expect(findPayeesByName("Someone Else")).toEqual([]);
  });

  it("never leaks the internal relation field to the API shape", () => {
    expect(Object.keys(listPayees()[0]).sort()).toEqual([
      "accountMasked",
      "displayName",
      "id",
      "kind",
      "lastSentAt",
      "lastSentSen",
      "nickname",
      "saved",
    ]);
  });
});

describe("accounts and bills", () => {
  it("reports the opening balance and refuses to go negative", () => {
    expect(balance()).toBe(482_000);
    expect(debit(2_000)).toBe(480_000);
    expect(balance()).toBe(480_000);
    expect(() => debit(999_000)).toThrow(/insufficient/);
    expect(() => debit(1.5)).toThrow(/whole number/);
    expect(() => debit(0)).toThrow(/whole number/);
    expect(balance()).toBe(480_000);
  });

  it("lists the bills, soonest due first, returning copies", () => {
    const bills = listBills();
    expect(bills.map((b) => b.id)).toEqual(["bill_tnb_oct", "bill_unifi_oct", "bill_air_oct", "bill_air_nov"]);
    bills[0].paid = true;
    expect(getBank().bills[0].paid).toBe(false);
  });
});

describe("spendSummary", () => {
  const now = "2026-10-20T00:00:00.000Z";

  it("sums the month and fills every budget from the transactions", () => {
    const summary = spendSummary("month", now);

    expect(summary.period).toBe("month");
    expect(summary.from).toBe("2026-10-01T00:00:00.000Z");
    expect(summary.to).toBe("2026-10-31T23:59:59.999Z");
    // 48000 groceries + 9200 transport + 14200 utilities + 3100 health + 28000 family.
    expect(summary.totalSen).toBe(102_500);

    expect(summary.byCategory[0]).toEqual({ category: "groceries", totalSen: 48_000 });
    expect(summary.budgets.map((b) => [b.category, b.spentSen])).toEqual([
      ["groceries", 48_000],
      ["transport", 9_200],
      ["utilities", 14_200],
      ["health", 3_100],
    ]);
    expect(summary.topMerchants[0]).toEqual({ merchant: "Lotus's", totalSen: 24_950, count: 3 });
  });

  it("drops rows outside the last seven days for a weekly summary", () => {
    const summary = spendSummary("week", now);

    expect(summary.from).toBe("2026-10-13T00:00:00.000Z");
    expect(summary.to).toBe(now);
    expect(summary.totalSen).toBe(25_270);
    expect(summary.budgets.find((b) => b.category === "groceries")?.spentSen).toBe(16_460);
    expect(summary.budgets.find((b) => b.category === "utilities")?.spentSen).toBe(0);
  });

  it("rejects an unreadable clock instead of guessing a period", () => {
    expect(() => spendSummary("month", "not a date")).toThrow(/invalid now/);
  });
});
