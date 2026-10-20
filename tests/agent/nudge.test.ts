// The 80% budget nudge must reach the chat reply, not just the tool layer: a parent who asks what
// they spent on a category that is nearly gone should be told so in the same answer.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { attachAuditLog } from "@/server/audit/log";
import { resetBank } from "@/server/bank/store";
import { parseTurn, resetSessions } from "@/server/agent/agent";
import { mockDriver } from "@/server/agent/llm";

const now = "2026-10-20T04:00:00.000Z";
const SESSION = "s_nudge";

async function turn(text: string) {
  const result = await parseTurn(SESSION, text, { now, driver: mockDriver() });
  return result.messages[result.messages.length - 1];
}

beforeEach(() => {
  resetBank();
  resetSessions();
  attachAuditLog(join(mkdtempSync(join(tmpdir(), "family-nudge-")), "audit-log.jsonl"));
});

describe("budget nudge in the chat reply", () => {
  it("carries the nudge when the category is at 80% (groceries: RM480 of RM600)", async () => {
    const reply = await turn("how much did I spend on groceries");
    expect(reply.text).toContain("RM480.00");
    expect(reply.text).toMatch(/used 80% of your groceries budget/);
    expect(reply.text).toMatch(/11 days left/);
  });

  it("does not nudge a healthy category (transport: RM92 of RM250)", async () => {
    const reply = await turn("how much did I spend on transport");
    expect(reply.text).toContain("RM92.00");
    expect(reply.text).not.toMatch(/used \d+% of your/);
    expect(reply.text).not.toMatch(/days left/);
  });
});
