// l11 — THE LIMITS MUST NOT RESET WITH THE SESSION.
//
// `sessionId` is a client-supplied string that the chat route passes straight to the agent, so a
// caller who starts a new conversation for every turn used to reset the per-payee cumulative rule,
// the repeat counter and the scam flag: three RM200 transfers to the same grandson, from three ids,
// and the account had moved RM600 with the engine never seeing two payments at once.
//
// What holds now is the ledger, not the conversation: every transfer and bill payment the account has
// executed in the last 24 hours, matched by payeeId. The seeded October rows carry no payee, so they
// never count, and the intent under decision is excluded so a re-gate does not count its own money.
// The per-conversation repeat check is deliberately left as it was.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { parseTurn, resetSessions } from "@/server/agent/agent";
import { resetApprovals } from "@/server/approvals/store";
import { attachAuditLog } from "@/server/audit/log";
import { balance, resetBank } from "@/server/bank/store";
import type { ChatResponse, ResolveResponse } from "@/server/contract";
import { POST as resolveApproval } from "@/server/routes/approval-resolve";
import { run as transfer } from "@/server/tools/transfer";

const OPENING = 482_000;
const ETHAN = "p_ethan";

function post(path: string, payload: object): Request {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

/** One turn in its own conversation id — the attack the fix is for. */
async function say(sessionId: string, text: string): Promise<ChatResponse> {
  const { POST: chat } = await import("@/server/routes/chat");
  const res = await chat(post("/api/chat", { sessionId, text }));
  expect(res.status).toBe(200);
  return (await res.json()) as ChatResponse;
}

async function approve(id: string, by = "Nurul (daughter)"): Promise<ResolveResponse> {
  const res = await resolveApproval(post(`/api/approvals/${id}/resolve`, { decision: "approve", by }), {
    params: Promise.resolve({ id }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as ResolveResponse;
}

beforeEach(() => {
  resetBank();
  resetSessions();
  resetApprovals();
  attachAuditLog(join(mkdtempSync(join(tmpdir(), "family-sessions-")), "audit-log.jsonl"));
});

describe("the per-payee total survives a new session id", () => {
  it("holds the third RM200 after two have moved, and moves only RM400 in all", async () => {
    const first = await say("s_one", "send RM200 to Ethan");
    expect(first.execution).not.toBeNull();
    expect(balance()).toBe(OPENING - 20_000);

    // A different conversation, the same grandson: the ledger remembers what the session forgot.
    const second = await say("s_two", "send RM200 to Ethan");
    expect(second.execution).toBeNull();
    expect(second.pending?.verdict).toBe("confirm");
    expect(second.pending?.reasonCode).toBe("CONFIRM_CUMULATIVE_PAYEE");

    // The family says yes to it: RM400 has now gone to Ethan, across two conversations.
    await approve(second.pending!.id);
    expect(balance()).toBe(OPENING - 40_000);

    const third = await say("s_three", "send RM200 to Ethan");
    expect(third.execution).toBeNull();
    expect(third.pending?.reasonCode).toBe("CONFIRM_CUMULATIVE_PAYEE");
    expect(balance()).toBe(OPENING - 40_000);
  });

  it("still lets one RM200 under the cap through", async () => {
    const only = await say("s_single", "send RM200 to Ethan");
    expect(only.execution).not.toBeNull();
    expect(balance()).toBe(OPENING - 20_000);
  });
});

describe("what the ledger does not count", () => {
  it("ignores the seeded October rows, which carry no payee", () => {
    // tx_021 is RM50 to Ethan Lim on 2026-10-18T02:30Z. At 09:00Z it sits inside the 24-hour window,
    // so an engine that took every family-category row would add it: 50 + 300 = 350, over the RM300
    // per-payment ceiling, and this would be a confirm instead of an ordinary payment.
    //
    // Two readers now look at the same ledger. The engine reads payeeId only, so the seeded row is
    // still invisible to it and the cumulative rule must not fire. The guardian reads by merchant
    // name, so it does count that row: Ethan's usual is about RM100, and RM300 is three times it.
    // The hold below is the guardian's, not evidence that the cumulative edge came back.
    const r = transfer({
      payeeId: ETHAN,
      amountSen: 30_000,
      provenance: "typed",
      turnText: "send RM300 to Ethan",
      now: "2026-10-18T09:00:00.000Z",
    });
    expect(r.decision?.reasonCode).not.toBe("CONFIRM_CUMULATIVE_PAYEE");
    expect(r.decision?.guardian?.verdict).toBe("raise");
    expect(r.decision?.guardian?.trail.find((s) => s.step === "Amount")?.finding).toBe("odd");
    expect(r.decision?.reasonCode).toBe("HOLD_GUARDIAN_STORY");
    expect(r.decision?.verdict).toBe("hold");
    expect(r.executed).toBe(false);
  });

  it("still lets an ordinary RM100 to Ethan through inside the window", () => {
    // The same day, the same seeded row in range: RM100 is in line with Ethan's usual, so neither
    // reader has anything to say and the money moves.
    const r = transfer({
      payeeId: ETHAN,
      amountSen: 10_000,
      provenance: "typed",
      turnText: "send RM100 to Ethan",
      now: "2026-10-18T09:00:00.000Z",
    });
    expect(r.decision?.reasonCode).toBe("OK_WITHIN_LIMITS");
    expect(r.decision?.verdict).toBe("allow");
    expect(r.executed).toBe(true);
  });

  it("ignores the intent's own earlier execution when it is checked again", () => {
    // A pending intent keeps its id across a correction and across the family's yes, so the same id
    // can reach the gate twice. Counting the first execution against the second would refuse a
    // payment the ledger has not actually made twice.
    const first = transfer({ payeeId: ETHAN, amountSen: 20_000, intentId: "i_regate", turnText: "send RM200 to Ethan" });
    expect(first.decision?.verdict).toBe("allow");

    const again = transfer({ payeeId: ETHAN, amountSen: 20_000, intentId: "i_regate", turnText: "send RM200 to Ethan" });
    expect(again.decision?.verdict).toBe("allow");
  });

  it("counts a bill payment and a transfer to the same biller together", async () => {
    // A biller is a payee too. The bill is RM58 and its last one was RM61, so the bill itself is an
    // ordinary payment; a RM250 transfer to the same biller from another conversation then crosses
    // the RM300 ceiling and has to wait.
    const bill = await say("s_bill", "pay my Air Selangor bill");
    expect(bill.execution).not.toBeNull();

    const topUp = await say("s_transfer", "send RM250 to Air Selangor");
    expect(topUp.execution).toBeNull();
    expect(topUp.pending?.reasonCode).toBe("CONFIRM_CUMULATIVE_PAYEE");
  });
});
