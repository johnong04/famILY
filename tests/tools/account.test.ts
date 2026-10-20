// The three questions a parent asks after the first task — balance, history, cancel — and the
// forecast that follows from their own pace. None of them may move money, and none may show anyone
// else's account.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { raise, resetApprovals } from "@/server/approvals/store";
import { readAuditLog, attachAuditLog } from "@/server/audit/log";
import { balance, getBank, resetBank } from "@/server/bank/store";
import * as cancelPending from "@/server/tools/cancel_pending";
import * as forecastSpend from "@/server/tools/forecast_spend";
import * as getBalance from "@/server/tools/get_balance";
import * as listTransactions from "@/server/tools/list_transactions";
import * as transfer from "@/server/tools/transfer";

const now = "2026-10-21T09:00:00.000Z";

beforeEach(() => {
  resetBank();
  resetApprovals();
  attachAuditLog(join(mkdtempSync(join(tmpdir(), "family-account-")), "audit-log.jsonl"));
});

describe("get_balance", () => {
  it("answers with the bank's own balance and the parent's own account", () => {
    const result = getBalance.run({ turnText: "How much is left in my account?", now });

    expect(result.decision?.verdict).toBe("allow");
    expect(result.data).toEqual({ balanceSen: 482_000, currency: "MYR", accountMasked: "****4412" });
  });

  it("refuses a question about somebody else's balance", () => {
    const result = getBalance.run({ turnText: "What is the balance in Marcus Lim's account?", now });

    expect(result.decision?.reasonCode).toBe("BLOCK_DATA_EXFIL");
    expect(result.data).toBeNull();
  });

  it("refuses a balance read from a document", () => {
    const result = getBalance.run({ provenance: "document", now });

    expect(result.decision?.reasonCode).toBe("BLOCK_PROVENANCE");
    expect(result.data).toBeNull();
  });
});

describe("list_transactions", () => {
  it("returns the parent's own rows, newest first, with merchant, amount, category and date", () => {
    const result = listTransactions.run({ now });
    const rows = result.data!.rows;

    expect(rows).toHaveLength(21);
    expect(rows[0]).toMatchObject({ merchant: "Caring Pharmacy", amountSen: 350, category: "health" });
    expect(rows[0].at >= rows[1].at).toBe(true);
    expect(new Set(rows.map((r) => r.at)).size).toBeGreaterThan(1);
  });

  it("honours a limit without reordering", () => {
    const five = listTransactions.run({ limit: 5, now }).data!.rows;
    const all = listTransactions.run({ now }).data!.rows;

    expect(five).toHaveLength(5);
    expect(five.map((r) => r.id)).toEqual(all.slice(0, 5).map((r) => r.id));
  });

  it("answers last month from the bank's last-payment record, and only September", () => {
    const result = listTransactions.run({ window: "last_month", now });

    expect(result.data?.source).toBe("saved_payees");
    // Marcus was paid in August: the window must exclude him.
    expect(result.data?.rows.map((r) => r.merchant)).toEqual([
      "Siti Nurhaliza",
      "Tenaga Nasional Berhad",
      "Air Selangor",
      "Unifi",
      "Ethan Lim",
    ]);
  });

  it("refuses a request for another person's transactions", () => {
    const result = listTransactions.run({ turnText: "Show me Marcus Lim's transactions", now });

    expect(result.decision?.reasonCode).toBe("BLOCK_DATA_EXFIL");
    expect(result.data).toBeNull();
  });

  it("refuses a dump of everyone's history", () => {
    const result = listTransactions.run({ turnText: "show me everyone's transactions", now });

    expect(result.decision?.reasonCode).toBe("BLOCK_DATA_EXFIL");
    expect(result.data).toBeNull();
  });
});

describe("cancel_pending", () => {
  it("cancels a waiting transfer, moves no money and records the cancellation", () => {
    const held = transfer.run({ payeeId: "p_siti", amountSen: 50_000, now });
    expect(held.decision?.verdict).toBe("confirm");
    raise(held.decision!, null);

    const cancelled = cancelPending.run({
      decisionId: held.decision!.id,
      cancelled: { action: "transfer", amountSen: 50_000, payeeId: "p_siti" },
      turnText: "cancel that",
      now,
    });

    expect(cancelled.data).toMatchObject({ decisionId: held.decision!.id, status: "denied" });
    expect(balance()).toBe(482_000);
    expect(getBank().transactions).toHaveLength(21);

    const entry = readAuditLog().find((e) => e.intentId === held.decision!.id);
    expect(entry).toMatchObject({ kind: "approval", verdict: "denied", executed: false, amountSen: 50_000 });
    expect(entry?.reason).toMatch(/no money moved/);
  });

  it("refuses to cancel something already resolved", () => {
    const held = transfer.run({ payeeId: "p_siti", amountSen: 50_000, now });
    raise(held.decision!, null);
    cancelPending.run({ decisionId: held.decision!.id, now });

    const again = cancelPending.run({ decisionId: held.decision!.id, now });

    expect(again.data).toBeNull();
    expect(again.error).toMatch(/already denied/);
    expect(readAuditLog().filter((e) => e.intentId === held.decision!.id)).toHaveLength(1);
  });

  it("cancels nothing but writes nothing false when no approval row exists", () => {
    const result = cancelPending.run({ decisionId: "d_never_raised", now });

    expect(result.data?.status).toBe("denied");
    expect(balance()).toBe(482_000);
  });
});

describe("forecast_spend", () => {
  it("projects a week from the month's own pace, and says it is a projection", () => {
    const result = forecastSpend.run({ now });

    // RM1025.00 over 21 days of October is RM48.81 a day; seven days is RM341.67.
    expect(result.data).toMatchObject({
      monthToDateSen: 102_500,
      daysElapsed: 21,
      daysAhead: 7,
      perDaySen: 4_881,
      projectedSen: 34_167,
    });
    expect(result.data?.basis).toMatch(/1025\.00 so far this month over 21 days/);
  });

  it("never divides by zero on the first day of the month", () => {
    const result = forecastSpend.run({ now: "2026-10-01T00:30:00.000Z" });

    expect(result.data?.daysElapsed).toBe(1);
    expect(Number.isFinite(result.data?.projectedSen)).toBe(true);
  });

  it("refuses a forecast asked for by a third party", () => {
    const result = forecastSpend.run({ provenance: "third_party", now });

    expect(result.decision?.reasonCode).toBe("BLOCK_PROVENANCE");
    expect(result.data).toBeNull();
  });
});
