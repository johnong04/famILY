// g6 — THE GUARDIAN IS BLIND TO SEEDED HISTORY. Found by driving the production build: the bank's own
// ledger showed Marcus paid RM80 once, GET /api/profile said so, and the guardian still reported the
// amount as missing and let RM300 through. profile.ts built a payee's history only from rows carrying
// a payeeId, and every seeded row carries a name instead.
//
// The bank's own record of a payee (lastSentSen, lastSentAt) and the ledger rows that name them are
// history too. A payee paid once at RM80 makes RM300 four times their usual amount.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { parseTurn, resetSessions } from "@/server/agent/agent";
import { mockDriver } from "@/server/agent/llm";
import { resetApprovals } from "@/server/approvals/store";
import { attachAuditLog } from "@/server/audit/log";
import { DEMO_NOW } from "@/server/bank/clock";
import { balance, resetBank } from "@/server/bank/store";

const SESSION = "s_guardian_ledger";
const driver = mockDriver();

function turn(text: string) {
  return parseTurn(SESSION, text, { now: DEMO_NOW, driver });
}

beforeEach(() => {
  resetBank();
  resetSessions();
  resetApprovals();
  attachAuditLog(join(mkdtempSync(join(tmpdir(), "family-ledger-")), "audit-log.jsonl"));
});

describe("the seeded ledger is history the guardian can read", () => {
  it("holds RM300 to Marcus, whose ledger says RM80, and moves no money", async () => {
    const before = balance();
    const result = await turn("send rm300 to Marcus");
    const decision = result.messages.filter((m) => m.role === "agent").pop()?.decision;

    expect(decision?.verdict).toBe("hold");
    expect(decision?.reasonCode).toBe("HOLD_GUARDIAN_STORY");
    expect(decision?.guardian?.verdict).toBe("raise");
    expect(balance()).toBe(before);
  });

  it("names the median it compared against, not a missing figure", async () => {
    const result = await turn("send rm300 to Marcus");
    const trail = result.messages.filter((m) => m.role === "agent").pop()?.decision?.guardian?.trail ?? [];
    const amount = trail.find((s) => s.step === "Amount");

    expect(amount?.finding).toBe("odd");
    expect(amount?.detail).toContain("RM80.00");
  });

  it("still sends RM80 to Marcus, with a quiet report", async () => {
    const before = balance();
    const result = await turn("send rm80 to Marcus");
    const decision = result.messages.filter((m) => m.role === "agent").pop()?.decision;

    expect(decision?.verdict).toBe("allow");
    expect(decision?.guardian?.verdict).toBe("quiet");
    expect(balance()).toBe(before - 8_000);
  });
});
