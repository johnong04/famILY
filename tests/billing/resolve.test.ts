// A named biller must never become a different biller. The demo failure: after the TNB bill was paid,
// "pay my TNB bill" fell through the unpaid list and paid Unifi or Air Selangor — money moved to the
// wrong account because the one the parent named was already settled. Resolution now reads all bills,
// so a named biller either resolves to its own bill (paid or not) or the agent asks; it never guesses.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { attachAuditLog } from "@/server/audit/log";
import { balance, getBank, listBills, listStoredPayees, resetBank } from "@/server/bank/store";
import { parseTurn, resetSessions } from "@/server/agent/agent";
import { mockDriver, mockProposal } from "@/server/agent/llm";

const now = "2026-10-20T04:00:00.000Z";
const SESSION = "s_billing";
const OPENING = 482_000;
const driver = mockDriver();

const turn = (text: string) => parseTurn(SESSION, text, { now, driver });

/** The state after the TNB bill has been settled by an earlier turn. */
function settle(billId: string): void {
  const bill = getBank().bills.find((b) => b.id === billId);
  if (!bill) throw new Error(`no bill ${billId}`);
  bill.paid = true;
}

const paidBillIds = (): string[] => listBills().filter((b) => b.paid).map((b) => b.id);

function propose(text: string) {
  return mockProposal({ text, history: [], payees: listStoredPayees(), bills: listBills(), budgets: [] })[0];
}

beforeEach(() => {
  resetBank();
  resetSessions();
  attachAuditLog(join(mkdtempSync(join(tmpdir(), "family-billing-")), "audit-log.jsonl"));
});

describe("bill resolution names one biller and never substitutes another", () => {
  it("resolves 'pay my tnb bill' to bill_tnb_oct while it is unpaid", () => {
    expect(propose("pay my tnb bill")).toMatchObject({ action: "pay_bill", billId: "bill_tnb_oct" });
  });

  it("resolves 'pay my tnb bill' to bill_tnb_oct after it is already paid", () => {
    settle("bill_tnb_oct");
    expect(propose("pay my tnb bill")).toMatchObject({ action: "pay_bill", billId: "bill_tnb_oct" });
  });

  it("says the named bill is already paid in one sentence and moves no money", async () => {
    settle("bill_tnb_oct");

    const r = await turn("pay my tnb bill");
    const agent = r.messages.at(-1);

    expect(agent?.text).toMatch(/already paid/i);
    expect(agent?.text).toMatch(/TNB/i);
    expect(agent?.text.split(/[.!?]\s/).filter(Boolean)).toHaveLength(1);
    expect(agent?.decision).toBeUndefined();
    expect(r.execution).toBeNull();
    expect(r.pending).toBeNull();
    expect(balance()).toBe(OPENING);
    expect(paidBillIds()).toEqual(["bill_tnb_oct"]);
  });

  it("asks which bill when the turn names no known biller instead of picking one", async () => {
    const r = await turn("pay my astro bill");
    const agent = r.messages.at(-1);

    expect(agent?.text).toMatch(/which bill/i);
    expect(agent?.decision).toBeUndefined();
    expect(r.execution).toBeNull();
    expect(r.pending).toBeNull();
    expect(balance()).toBe(OPENING);
    expect(paidBillIds()).toEqual([]);
  });

  it("never touches another biller's bill when TNB is asked for twice after it is settled", async () => {
    settle("bill_tnb_oct");

    await turn("pay my tnb bill");
    const second = await turn("pay my TNB bill");

    expect(second.messages.at(-1)?.text).toMatch(/already paid/i);
    expect(second.execution).toBeNull();
    expect(balance()).toBe(OPENING);
    expect(getBank().bills.find((b) => b.id === "bill_unifi_oct")?.paid).toBe(false);
    expect(getBank().bills.find((b) => b.id === "bill_air_oct")?.paid).toBe(false);
    expect(paidBillIds()).toEqual(["bill_tnb_oct"]);
  });
});
