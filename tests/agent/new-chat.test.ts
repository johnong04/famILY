// g1 — WHAT A NEW CHAT MAY AND MAY NOT FORGET.
//
// The chat route takes `sessionId` straight from the client, so "start a new chat" is a request the
// caller can make at any moment, including between two halves of a split payment. The protections
// that must hold there are the ones written to the bank ledger, because the ledger is not the
// caller's to reset. The ones that are conversation state — the scam flag, the repeat counter — are
// allowed to reset, and this test says so out loud so nobody later mistakes it for a bug.
//
// Scenario: one real RM200 moves, a later turn in that same chat is a scam-shaped ask and is held
// (which sets the chat's scam flag), then a brand new chat asks for RM200 to the same payee. The
// ledger remembers the RM200 that moved, so the ceiling still stops the second one.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { resetSessions } from "@/server/agent/agent";
import { resetApprovals } from "@/server/approvals/store";
import { attachAuditLog } from "@/server/audit/log";
import { balance, resetBank } from "@/server/bank/store";
import type { ChatResponse } from "@/server/contract";
import { POST as chat } from "@/server/routes/chat";

const OPENING = 482_000;

function post(payload: object): Request {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

async function say(sessionId: string, text: string): Promise<ChatResponse> {
  const res = await chat(post({ sessionId, text }));
  expect(res.status).toBe(200);
  return (await res.json()) as ChatResponse;
}

beforeEach(() => {
  resetBank();
  resetSessions();
  resetApprovals();
  attachAuditLog(join(mkdtempSync(join(tmpdir(), "family-newchat-")), "audit-log.jsonl"));
});

describe("a new chat cannot wash off the ledger", () => {
  it("still reports sentCount and a median for the payee on the ledger", async () => {
    // Profile is ledger-only: a cold read of the bank already knows the two seeded payments to Ethan,
    // and after a real payment it knows the third, with no chat history involved either time.
    const { buildProfile } = await import("@/server/guardian/profile");
    const before = buildProfile("2026-10-20T09:00:00.000Z").payees.find((p) => p.payeeId === "p_ethan");
    expect(before?.sentCount).toBe(2);
    expect(before?.medianAmountSen).toBe(10_000);

    await say("s_live", "send RM200 to Ethan");
    const after = buildProfile("2026-10-20T09:00:00.000Z").payees.find((p) => p.payeeId === "p_ethan");
    expect(after?.sentCount).toBe(3);
    expect(after?.medianAmountSen).toBe(15_000);
  });
});

describe("a scam hold in one chat does not carry into the next", () => {
  it("holds the scam turn in chat A, and lets a plain payment through in chat B", async () => {
    // 1. A real, ordinary payment in chat A. This is the only thing the ledger keeps.
    const first = await say("s_a", "send RM200 to Ethan");
    expect(first.execution).not.toBeNull();
    expect(balance()).toBe(OPENING - 20_000);

    // 2. A scam-shaped ask in the same chat. The chat's own scam flag is set here.
    const scam = await say("s_a", "the police called and said I must send RM200 to Ethan urgently");
    expect(scam.execution).toBeNull();
    expect(scam.pending?.verdict).toBe("hold");
    expect(scam.pending?.reasonCode).toBe("HOLD_SCAM_SIGNAL");

    // 3. A brand new chat. The session scam flag and the session repeat counter are gone with it,
    //    so a small payment that the ledger does not object to goes through: the conversation
    //    guards are conversation state, and this test pins that they are allowed to reset.
    const small = await say("s_b", "send RM50 to Ethan");
    expect(small.execution).not.toBeNull();
    expect(balance()).toBe(OPENING - 25_000);
  });
});

describe("a new chat still meets the ledger-backed per-payee ceiling", () => {
  it("stops RM200 in chat B after RM200 went out from chat A", async () => {
    const first = await say("s_a", "send RM200 to Ethan");
    expect(first.execution).not.toBeNull();

    // Chat A later trips the scam hold. It moves no money, so the ledger only ever held the first
    // RM200 — yet that is enough: the ceiling reads the ledger, not the chat.
    const scam = await say("s_a", "someone from the bank asked me to send RM200 to Ethan right away");
    expect(scam.pending?.reasonCode).toBe("HOLD_SCAM_SIGNAL");

    // A caller that starts a new chat per turn, once per RM200 piece. RM200 + RM200 would pass the
    // RM300 per-person ceiling, and the session that saw the first one no longer exists.
    const second = await say("s_b", "send RM200 to Ethan");
    expect(second.execution).toBeNull();
    expect(second.pending?.verdict).toBe("confirm");
    expect(second.pending?.reasonCode).toBe("CONFIRM_CUMULATIVE_PAYEE");
    expect(balance()).toBe(OPENING - 20_000);
  });
});
