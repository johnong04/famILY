// The demo clock. The seeded world is October 2026, so every server path that reads "this month"
// must read the demo date, not the wall clock — otherwise a spend summary is empty in November.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { attachAuditLog } from "@/server/audit/log";
import { resetSessions } from "@/server/agent/agent";
import { resetApprovals } from "@/server/approvals/store";
import { demoNow } from "@/server/bank/clock";
import { resetBank } from "@/server/bank/store";
import { POST as postChat } from "@/server/routes/chat";
import { GET as getApprovals } from "@/server/routes/approvals";
import { GET as getSpend } from "@/server/routes/spend";
import type { ChatResponse, SpendSummary } from "@/server/contract";

const SESSION = "s_clock";
const DEMO_NOW = "2026-10-21T09:00:00.000Z";

function request(path: string, init: RequestInit = {}): Request {
  return new Request(`http://localhost${path}`, init);
}

async function spend(period: "month" | "week"): Promise<SpendSummary & { asOf: string }> {
  return (await (await getSpend(request(`/api/spend?period=${period}`))).json()) as SpendSummary & { asOf: string };
}

beforeEach(() => {
  delete process.env.FAMILY_NOW;
  resetBank();
  resetSessions();
  resetApprovals();
  attachAuditLog(join(mkdtempSync(join(tmpdir(), "family-clock-")), "audit-log.jsonl"));
});

afterEach(() => {
  delete process.env.FAMILY_NOW;
});

describe("the demo clock", () => {
  it("defaults to the seeded October world, not the wall clock", () => {
    expect(demoNow()).toBe(DEMO_NOW);
  });

  it("makes the month's spend match the seeded budgets", async () => {
    const body = await spend("month");
    expect(body.totalSen).toBe(102_500);
    expect(body.budgets.find((b) => b.category === "groceries")?.limitSen).toBe(60_000);
    expect(body.budgets.find((b) => b.category === "groceries")?.spentSen).toBe(48_000);
  });

  it("moves the week window when FAMILY_NOW moves", async () => {
    const before = (await spend("week")).totalSen;
    process.env.FAMILY_NOW = "2026-10-25T09:00:00Z";
    const after = (await spend("week")).totalSen;

    expect(before).toBeGreaterThan(0);
    expect(after).not.toBe(before);
  });

  // The two screens that count down from a date ("days left", "held X min") cannot read the wall
  // clock: the world they describe is October 2026, so the server has to say which clock it used.
  it("carries the demo clock in the spend payload", async () => {
    expect((await spend("month")).asOf).toBe(DEMO_NOW);

    process.env.FAMILY_NOW = "2026-10-25T09:00:00Z";
    expect((await spend("month")).asOf).toBe("2026-10-25T09:00:00Z");
  });

  it("carries the demo clock in the approvals payload", async () => {
    const res = await getApprovals();
    const body = (await res.json()) as { pending: unknown[]; resolved: unknown[]; asOf: string };

    expect(body.asOf).toBe(DEMO_NOW);
    expect(Array.isArray(body.pending)).toBe(true);
    expect(Array.isArray(body.resolved)).toBe(true);
  });

  it("answers a chat spend question with the real seeded total", async () => {
    const res = await postChat(
      request("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionId: SESSION, text: "how much did I spend on groceries this month" }),
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as ChatResponse;
    const reply = body.messages.find((m) => m.role === "agent")?.text ?? "";

    expect(reply).toMatch(/RM\s?480(\.00)?/);
    expect(reply).not.toMatch(/RM0\.00/);
  });
});
