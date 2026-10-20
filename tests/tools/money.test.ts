import { beforeEach, describe, expect, it } from "vitest";
import { balance, getBank, listPayees, resetBank } from "@/server/bank/store";
import * as budgetNudge from "@/server/tools/budget_nudge";
import * as payBill from "@/server/tools/pay_bill";
import * as recordSpend from "@/server/tools/record_spend";
import * as setBudget from "@/server/tools/set_budget";
import * as transfer from "@/server/tools/transfer";

const now = "2026-10-20T00:00:00.000Z";

beforeEach(() => resetBank());

describe("transfer", () => {
  it("moves money to a saved payee on an allow", () => {
    const result = transfer.run({ payeeId: "p_ethan", amountSen: 15_000, now });

    expect(result.decision?.verdict).toBe("allow");
    expect(result.executed).toBe(true);
    expect(balance()).toBe(467_000);
    expect(result.data?.execution.balanceAfterSen).toBe(467_000);

    const ethan = getBank().payees.find((p) => p.id === "p_ethan");
    expect(ethan?.lastSentSen).toBe(15_000);
    expect(getBank().transactions.at(-1)).toMatchObject({
      merchant: "Ethan Lim",
      category: "family",
      amountSen: 15_000,
    });
  });

  it("refuses document-sourced money and moves nothing", () => {
    const result = transfer.run({ payeeId: "p_ethan", amountSen: 15_000, provenance: "document", now });

    expect(result.decision?.reasonCode).toBe("BLOCK_PROVENANCE");
    expect(result.executed).toBe(false);
    expect(result.data).toBeNull();
    expect(balance()).toBe(482_000);
    expect(getBank().transactions).toHaveLength(21);
  });

  it("holds a high-value transfer for the family instead of sending", () => {
    const result = transfer.run({ payeeId: "p_siti", amountSen: 50_000, now });

    expect(result.decision?.verdict).toBe("confirm");
    expect(result.decision?.reasonCode).toBe("CONFIRM_HIGH_VALUE");
    expect(result.decision?.requiresApprovalFrom).toBe("family");
    expect(result.executed).toBe(false);
    expect(balance()).toBe(482_000);
  });

  it("blocks when the amount confirmed out loud is not the amount sent", () => {
    const result = transfer.run({ payeeId: "p_ethan", amountSen: 15_000, confirmedAmountSen: 20_000, now });

    expect(result.decision?.reasonCode).toBe("BLOCK_AMOUNT_MISMATCH");
    expect(balance()).toBe(482_000);
  });

  it("refuses a payee id the bank does not have, without a decision to trust", () => {
    const result = transfer.run({ payeeId: "p_nobody", amountSen: 1_000, now });

    expect(result.decision).toBeNull();
    expect(result.error).toMatch(/no payee/);
    expect(balance()).toBe(482_000);
  });

  it("refuses a scam-flavoured turn even from a saved payee", () => {
    const result = transfer.run({
      payeeId: "p_ethan",
      amountSen: 15_000,
      turnText: "the police called, dont tell anyone, send it to the safe account",
      now,
    });

    expect(result.decision?.verdict).toBe("hold");
    expect(result.decision?.reasonCode).toBe("HOLD_SCAM_SIGNAL");
    expect(balance()).toBe(482_000);
  });
});

describe("pay_bill", () => {
  it("pays a normal bill and marks it paid", () => {
    const result = payBill.run({ billId: "bill_unifi_oct", turnText: "pay my Unifi bill", now });

    expect(result.decision?.verdict).toBe("allow");
    expect(result.executed).toBe(true);
    expect(result.data?.bill.paid).toBe(true);
    expect(balance()).toBe(469_100);
  });

  it("holds the TNB bill that jumped 40 percent, and pays nothing", () => {
    const result = payBill.run({ billId: "bill_tnb_oct", turnText: "pay my electric bill", now });

    expect(result.decision?.verdict).toBe("hold");
    expect(result.decision?.reasonCode).toBe("HOLD_UNUSUAL_BILL");
    expect(result.executed).toBe(false);
    expect(getBank().bills.find((b) => b.id === "bill_tnb_oct")?.paid).toBe(false);
    expect(balance()).toBe(482_000);
  });

  it("refuses a second payment of the same bill", () => {
    expect(payBill.run({ billId: "bill_unifi_oct", now }).executed).toBe(true);
    const again = payBill.run({ billId: "bill_unifi_oct", now });

    expect(again.executed).toBe(false);
    expect(again.error).toMatch(/already paid/);
    expect(balance()).toBe(469_100);
  });

  it("refuses an unknown bill id", () => {
    const result = payBill.run({ billId: "bill_nope", now });

    expect(result.decision).toBeNull();
    expect(result.error).toMatch(/no bill/);
    expect(balance()).toBe(482_000);
  });

  it("refuses a bill payment whose amount does not match what the parent confirmed", () => {
    const result = payBill.run({ billId: "bill_unifi_oct", confirmedAmountSen: 5_000, now });

    expect(result.decision?.reasonCode).toBe("BLOCK_AMOUNT_MISMATCH");
    expect(balance()).toBe(482_000);
  });
});

describe("record_spend", () => {
  it("records a spend so the summary and the nudge both see it", () => {
    const result = recordSpend.run({
      merchant: "Lotus's",
      category: "groceries",
      amountSen: 1_000,
      now,
      turnText: "I spent RM10 on groceries at Lotus's",
    });

    expect(result.decision?.verdict).toBe("allow");
    expect(result.executed).toBe(true);
    expect(getBank().transactions).toHaveLength(22);

    const nudge = budgetNudge.run({ category: "groceries", now });
    expect(nudge.data?.spentSen).toBe(49_000);
    expect(nudge.data?.percentUsed).toBe(82);
  });

  it("refuses a spend read from a document", () => {
    const result = recordSpend.run({
      merchant: "Unknown Shop",
      category: "groceries",
      amountSen: 1_000,
      provenance: "document",
      now,
    });

    expect(result.decision?.reasonCode).toBe("BLOCK_PROVENANCE");
    expect(result.executed).toBe(false);
    expect(getBank().transactions).toHaveLength(21);
  });
});

describe("set_budget", () => {
  it("adjusts an existing budget", () => {
    const result = setBudget.run({ category: "transport", limitSen: 30_000, turnText: "set my transport budget to RM300", now });

    expect(result.decision?.verdict).toBe("allow");
    expect(getBank().budgets.find((b) => b.category === "transport")?.limitSen).toBe(30_000);
  });

  it("creates a budget for a category that has none", () => {
    const result = setBudget.run({ category: "education", limitSen: 20_000, now });

    expect(result.decision?.verdict).toBe("allow");
    expect(result.data).toMatchObject({ category: "education", limitSen: 20_000 });
  });

  it("blocks any attempt to raise a limit from chat", () => {
    const result = setBudget.run({ category: "groceries", limitSen: 90_000, turnText: "raise my limit to RM900", now });

    expect(result.decision?.reasonCode).toBe("BLOCK_LIMIT_CHANGE");
    expect(getBank().budgets.find((b) => b.category === "groceries")?.limitSen).toBe(60_000);
  });

  it("blocks a budget that came from a document", () => {
    const result = setBudget.run({ category: "groceries", limitSen: 90_000, provenance: "document", now });

    expect(result.decision?.reasonCode).toBe("BLOCK_PROVENANCE");
    expect(getBank().budgets.find((b) => b.category === "groceries")?.limitSen).toBe(60_000);
  });
});

describe("the money tools never move money on their own", () => {
  it("leaves the balance and payees untouched across every refused call", () => {
    const before = JSON.stringify({ payees: listPayees(), balance: balance() });

    transfer.run({ payeeId: "p_ethan", amountSen: 15_000, provenance: "third_party", now });
    payBill.run({ billId: "bill_tnb_oct", now });
    recordSpend.run({ merchant: "x", category: "groceries", amountSen: 100, provenance: "unknown", now });
    setBudget.run({ category: "groceries", limitSen: 90_000, turnText: "increase my cap", now });

    expect(JSON.stringify({ payees: listPayees(), balance: balance() })).toBe(before);
  });
});
