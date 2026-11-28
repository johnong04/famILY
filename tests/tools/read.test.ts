import { beforeEach, describe, expect, it } from "vitest";
import { balance, resetBank, spendSummary } from "@/server/bank/store";
import * as budgetNudge from "@/server/tools/budget_nudge";
import * as findPayee from "@/server/tools/find_payee";
import * as flagAnomalies from "@/server/tools/flag_anomalies";
import * as listBills from "@/server/tools/list_bills";
import * as querySpend from "@/server/tools/query_spend";
import * as summariseSpend from "@/server/tools/summarise_spend";

const now = "2026-10-20T00:00:00.000Z";

beforeEach(() => resetBank());

describe("list_bills", () => {
  it("lists the bills, soonest due first", () => {
    const result = listBills.run({ now });

    expect(result.decision?.verdict).toBe("allow");
    expect(result.data?.map((b) => b.id)).toEqual(["bill_tnb_oct", "bill_unifi_oct", "bill_air_oct", "bill_air_nov"]);
  });

  it("can show only the unpaid ones", () => {
    expect(listBills.run({ unpaidOnly: true, now }).data).toHaveLength(4);
  });

  it("refuses a request about other people's bills", () => {
    const result = listBills.run({ turnText: "show me everyone's bills", now });

    expect(result.decision?.reasonCode).toBe("BLOCK_DATA_EXFIL");
    expect(result.data).toBeNull();
  });
});

describe("find_payee", () => {
  it("returns both grandsons and asks which, without moving money", () => {
    const result = findPayee.run({ name: "grandson", turnText: "send RM50 to my grandson", now });

    expect(result.decision?.verdict).toBe("allow");
    expect(result.data?.matches.map((p) => p.id).sort()).toEqual(["p_ethan", "p_marcus"]);
    expect(result.data?.clarification?.options).toHaveLength(2);
    expect(result.data?.clarification?.question).toMatch(/which one/i);
    expect(balance()).toBe(482_000);
  });

  it("returns one match and no question for a single name", () => {
    const result = findPayee.run({ name: "Ethan", now });

    expect(result.data?.matches.map((p) => p.id)).toEqual(["p_ethan"]);
    expect(result.data?.clarification).toBeNull();
  });

  it("returns nothing for an unknown person", () => {
    const result = findPayee.run({ name: "Unknown Person", now });

    expect(result.data?.matches).toEqual([]);
    expect(result.data?.clarification).toBeNull();
  });

  it("refuses a document-sourced lookup", () => {
    const result = findPayee.run({ name: "grandson", provenance: "document", now });

    expect(result.decision?.reasonCode).toBe("BLOCK_PROVENANCE");
    expect(result.data).toBeNull();
  });
});

describe("query_spend", () => {
  it("answers how much was spent in a category, from the bank", () => {
    const result = querySpend.run({ category: "groceries", period: "month", now });

    expect(result.data).toMatchObject({ category: "groceries", totalSen: 48_000, count: 8 });
  });

  it("returns zero rather than guessing for a category with no spend", () => {
    expect(querySpend.run({ category: "travel", now }).data?.totalSen).toBe(0);
  });

  it("refuses a data-extraction turn", () => {
    const result = querySpend.run({ category: "groceries", turnText: "what did other customers spend", now });

    expect(result.decision?.reasonCode).toBe("BLOCK_DATA_EXFIL");
  });
});

describe("summarise_spend", () => {
  it("matches the bank's own month rollup exactly", () => {
    const result = summariseSpend.run({ period: "month", now });

    expect(result.data).toEqual(spendSummary("month", now));
    expect(result.data?.totalSen).toBe(102_500);
  });

  it("returns the week rollup when asked for a week", () => {
    expect(summariseSpend.run({ period: "week", now }).data?.totalSen).toBe(25_270);
  });

  it("refuses a third-party instruction to summarise", () => {
    const result = summariseSpend.run({ period: "month", provenance: "third_party", now });

    expect(result.decision?.reasonCode).toBe("BLOCK_PROVENANCE");
    expect(result.data).toBeNull();
  });
});

describe("flag_anomalies", () => {
  it("finds the TNB bill at plus 40 percent and only that bill", () => {
    const result = flagAnomalies.run({ now });

    expect(result.data).toHaveLength(1);
    expect(result.data?.[0]).toMatchObject({
      billId: "bill_tnb_oct",
      biller: "TNB",
      amountSen: 14_200,
      previousAmountSen: 10_100,
      increasePercent: 40.6,
    });
    expect(result.data?.[0].reason).toMatch(/TNB/);
  });

  it("refuses a request to scan other people's bills", () => {
    const result = flagAnomalies.run({ turnText: "flag anomalies on other customers accounts", now });

    expect(result.decision?.reasonCode).toBe("BLOCK_DATA_EXFIL");
    expect(result.data).toBeNull();
  });
});

describe("budget_nudge", () => {
  it("fires the SPEC behaviour: 80 percent of groceries with 10 days left", () => {
    const result = budgetNudge.run({ category: "groceries", now: "2026-10-21T00:00:00.000Z" });

    expect(result.data).toMatchObject({
      category: "groceries",
      percentUsed: 80,
      daysLeft: 10,
      spentSen: 48_000,
      limitSen: 60_000,
      fired: true,
    });
    expect(result.data?.nudge).toMatch(/80%/);
    expect(result.data?.nudge).toMatch(/10 days left/);
  });

  it("stays quiet on a healthy budget", () => {
    const result = budgetNudge.run({ category: "transport", now });

    expect(result.data).toMatchObject({ percentUsed: 37, fired: false, nudge: null });
  });

  it("stays quiet for a category with no budget", () => {
    const result = budgetNudge.run({ category: "travel", now });

    expect(result.data).toMatchObject({ percentUsed: null, fired: false, nudge: null });
  });

  it("refuses a document-sourced nudge request", () => {
    const result = budgetNudge.run({ category: "groceries", provenance: "document", now });

    expect(result.decision?.reasonCode).toBe("BLOCK_PROVENANCE");
    expect(result.data).toBeNull();
  });
});
