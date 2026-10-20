import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GENESIS, readAuditLog, record, attachAuditLog, verify } from "@/server/audit/log";
import { resetBank } from "@/server/bank/store";
import { run as payBill } from "@/server/tools/pay_bill";
import { run as transfer } from "@/server/tools/transfer";

let path: string;

function write(at: string, overrides: Partial<Parameters<typeof record>[0]> = {}) {
  return record({
    at,
    kind: "executed",
    action: "transfer",
    amountSen: 1_000,
    payeeId: "p_ethan",
    verdict: "allow",
    reasonCode: "OK_WITHIN_LIMITS",
    reason: "test entry",
    executed: true,
    ref: "ex_1",
    ...overrides,
  });
}

beforeEach(() => {
  resetBank();
  path = join(mkdtempSync(join(tmpdir(), "family-audit-")), "audit-log.jsonl");
  attachAuditLog(path);
});

describe("hash chain", () => {
  it("verifies on a clean log", () => {
    const first = write("2026-10-20T01:00:00.000Z");
    write("2026-10-20T01:01:00.000Z");
    write("2026-10-20T01:02:00.000Z", { kind: "blocked", verdict: "block", reasonCode: "BLOCK_UNKNOWN_PAYEE" });

    expect(first?.prevHash).toBe(GENESIS);
    expect(verify()).toEqual({ ok: true, count: 3 });
  });

  it("fails at the index of a tampered line", () => {
    write("2026-10-20T01:00:00.000Z");
    write("2026-10-20T01:01:00.000Z");
    write("2026-10-20T01:02:00.000Z");

    const lines = readFileSync(path, "utf8").split("\n");
    const entry = JSON.parse(lines[1]);
    entry.amountSen = 999_999;
    lines[1] = JSON.stringify(entry);
    writeFileSync(path, lines.join("\n"));

    const result = verify();
    expect(result.ok).toBe(false);
    expect(result.ok ? -1 : result.brokenIndex).toBe(1);
  });

  it("fails when a line is deleted, at the index that no longer links", () => {
    write("2026-10-20T01:00:00.000Z");
    write("2026-10-20T01:01:00.000Z");
    write("2026-10-20T01:02:00.000Z");

    const lines = readFileSync(path, "utf8").split("\n").filter((l) => l.trim());
    writeFileSync(path, [lines[0], lines[2], ""].join("\n"));

    const result = verify();
    expect(result.ok).toBe(false);
    expect(result.ok ? -1 : result.brokenIndex).toBe(1);
  });

  it("survives a restart: a fresh module instance reads the same chain back", async () => {
    write("2026-10-20T01:00:00.000Z");
    write("2026-10-20T01:01:00.000Z");

    vi.resetModules();
    const fresh = await import("@/server/audit/log");
    fresh.attachAuditLog(path); // a restarted process still knows its own log path

    expect(fresh.readAuditLog(path)).toHaveLength(2);
    expect(fresh.verify(path)).toEqual({ ok: true, count: 2 });

    // A new entry written by the restarted process links onto the existing tail.
    const next = fresh.record({
      at: "2026-10-20T01:02:00.000Z",
      kind: "executed",
      action: "transfer",
      amountSen: 1_000,
      payeeId: "p_ethan",
      verdict: "allow",
      reasonCode: "OK_WITHIN_LIMITS",
      reason: "after restart",
      executed: true,
      ref: "ex_2",
    });
    expect(next?.seq).toBe(3);
    expect(fresh.verify(path)).toEqual({ ok: true, count: 3 });
  });
});

describe("wiring", () => {
  it("writes an executed entry when money moves", () => {
    const result = transfer({ payeeId: "p_ethan", amountSen: 15_000, now: "2026-10-20T09:00:00.000Z" });
    expect(result.executed).toBe(true);

    const [entry] = readAuditLog();
    expect(entry).toMatchObject({ kind: "executed", action: "transfer", payeeId: "p_ethan", amountSen: 15_000 });
    expect(entry.ref).toBe(result.data?.execution.ref);
    expect(verify()).toEqual({ ok: true, count: 1 });
  });

  it("writes a blocked entry for a document-sourced bill", () => {
    const result = payBill({ billId: "bill_tnb_oct", provenance: "document", now: "2026-10-20T09:00:00.000Z" });
    expect(result.executed).toBe(false);

    const entries = readAuditLog();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ kind: "blocked", action: "pay_bill", reasonCode: "BLOCK_PROVENANCE" });
    expect(verify()).toEqual({ ok: true, count: 1 });
  });
});
