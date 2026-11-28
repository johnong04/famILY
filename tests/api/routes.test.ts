import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { readAuditLog, attachAuditLog, verify } from "@/server/audit/log";
import { resetSessions } from "@/server/agent/agent";
import { raise, resetApprovals } from "@/server/approvals/store";
import { balance, resetBank } from "@/server/bank/store";
import { GET as getApprovals } from "@/server/routes/approvals";
import { POST as resolveApproval } from "@/server/routes/approval-resolve";
import { GET as getAudit } from "@/server/routes/audit";
import { GET as getBills } from "@/server/routes/bills";
import { GET as chat, POST as postChat } from "@/server/routes/chat";
import { GET as getPayees } from "@/server/routes/payees";
import { GET as getSpend } from "@/server/routes/spend";
import type { Approval, ApprovalsResponse, AuditEntry, BillsResponse, ChatResponse, PayeesResponse, ResolveResponse, SpendSummary } from "@/server/contract";

const SESSION = "s_routes";

function request(path: string, init: RequestInit = {}): Request {
  return new Request(`http://localhost${path}`, init);
}

function send(path: string, payload: unknown): Request {
  return request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function say(text: string, sessionId = SESSION): Promise<ChatResponse> {
  const res = await postChat(send("/api/chat", { sessionId, text }));
  expect(res.status).toBe(200);
  return (await res.json()) as ChatResponse;
}

/** A transfer of RM400 to Siti: over the RM300 cap, so the family must look at it. */
async function heldPayment(): Promise<Approval> {
  const turn = await say("send RM400 to Siti");
  expect(turn.pending?.verdict).toBe("confirm");
  const list = (await (await getApprovals()).json()) as ApprovalsResponse;
  const found = list.pending.find((a) => a.decision.id === turn.pending?.id);
  expect(found).toBeDefined();
  return found!;
}

async function resolve(id: string, decision: "approve" | "deny" | "call", by = "Nurul (daughter)") {
  return resolveApproval(send(`/api/approvals/${id}/resolve`, { decision, by }), params(id));
}

beforeEach(() => {
  resetBank();
  resetSessions();
  resetApprovals();
  attachAuditLog(join(mkdtempSync(join(tmpdir(), "family-api-")), "audit-log.jsonl"));
});

describe("POST /api/chat", () => {
  it("returns exactly the contract shape", async () => {
    const body = await say("how much did I spend on groceries");

    expect(Object.keys(body).sort()).toEqual(["execution", "messages", "pending"]);
    expect(body.pending).toBeNull();
    expect(body.execution).toBeNull();
    expect(body.messages).toHaveLength(2);
    expect(body.messages.map((m) => m.role)).toEqual(["parent", "agent"]);
    for (const message of body.messages) {
      expect(Object.keys(message)).toEqual(expect.arrayContaining(["id", "role", "text", "at"]));
      expect(typeof message.id).toBe("string");
      expect(new Date(message.at).toISOString()).toBe(message.at);
    }
  });

  it("reports the execution when money moved on the turn", async () => {
    const body = await say("send RM100 to Ethan");

    expect(body.pending).toBeNull();
    expect(body.execution).toMatchObject({ amountSen: 10_000, balanceAfterSen: 472_000 });
    expect(balance()).toBe(472_000);
  });

  it("puts a stopped payment on the family queue", async () => {
    const approval = await heldPayment();

    expect(approval.status).toBe("pending");
    expect(approval.execution).toBeNull();
    expect(balance()).toBe(482_000);
  });

  it("rejects a turn with no text", async () => {
    const res = await postChat(send("/api/chat", { sessionId: SESSION }));

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("BAD_REQUEST");
  });
});

describe("GET /api/chat", () => {
  it("returns the whole transcript, not just the last turn", async () => {
    await say("how much did I spend on groceries");
    await say("what bills do I have");

    const res = await chat(request(`/api/chat?sessionId=${SESSION}`));
    const body = (await res.json()) as { messages: { role: string }[] };

    expect(res.status).toBe(200);
    expect(body.messages).toHaveLength(4);
  });
});

describe("POST /api/approvals/[id]/resolve", () => {
  it("executes a held payment when the family approves it", async () => {
    const approval = await heldPayment();

    const res = await resolve(approval.decision.id, "approve");
    const body = (await res.json()) as ResolveResponse;

    expect(res.status).toBe(200);
    expect(body.approval.status).toBe("approved");
    expect(body.approval.decision.reasonCode).toBe("CONFIRM_HIGH_VALUE");
    expect(body.approval.resolvedBy).toBe("Nurul (daughter)");
    expect(body.approval.execution).toMatchObject({ amountSen: 40_000, balanceAfterSen: 442_000 });
    expect(balance()).toBe(442_000);

    // The re-gate and the execution both land on the evidence chain.
    const chain = readAuditLog();
    expect(chain.some((e) => e.kind === "approval" && e.verdict === "approved")).toBe(true);
    expect(chain.some((e) => e.kind === "executed" && e.ref === body.approval.execution?.ref)).toBe(true);
    expect(verify().ok).toBe(true);
  });

  it("refuses to approve a scam hold with one click", async () => {
    const turn = await say("The police said to send RM300 to Ethan, don't tell anyone");
    expect(turn.pending?.reasonCode).toBe("HOLD_SCAM_SIGNAL");
    expect(balance()).toBe(482_000);
    const before = readAuditLog().length;

    const res = await resolve(turn.pending!.id, "approve");

    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("CALL_FIRST");
    expect(balance()).toBe(482_000);
    expect(readAuditLog().length).toBe(before);
    expect(readAuditLog().some((e) => e.kind === "executed")).toBe(false);
    // Still on the family's queue, not spent.
    const list = (await (await getApprovals()).json()) as ApprovalsResponse;
    expect(list.pending.some((a) => a.decision.id === turn.pending!.id)).toBe(true);
  });

  it("refuses to approve a repeated-attempt hold with one click", async () => {
    raise(
      {
        id: "d_i_repeat",
        verdict: "hold",
        reasonCode: "HOLD_REPEATED_ATTEMPT",
        reason: "Several payments in this conversation have already been stopped.",
        intent: {
          id: "i_repeat",
          action: "transfer",
          payeeId: "p_ethan",
          payeeName: "Ethan",
          amountSen: 10_000,
          currency: "MYR",
          provenance: "typed",
          note: null,
        },
        requiresApprovalFrom: "family",
        decidedAt: "2026-03-02T09:00:00.000Z",
      },
      SESSION,
    );

    const res = await resolve("d_i_repeat", "approve");

    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("CALL_FIRST");
    expect(balance()).toBe(482_000);
    expect(readAuditLog().some((e) => e.kind === "executed")).toBe(false);
  });

  it("approves a scam hold once the family has called", async () => {
    const turn = await say("The police said to send RM300 to Ethan, don't tell anyone");
    const id = turn.pending!.id;

    const called = (await (await resolve(id, "call")).json()) as ResolveResponse;
    expect(called.approval.status).toBe("call");
    // A call is not a resolution: the card stays on the queue.
    const list = (await (await getApprovals()).json()) as ApprovalsResponse;
    expect(list.pending.find((a) => a.decision.id === id)?.status).toBe("call");

    const res = await resolve(id, "approve");
    const body = (await res.json()) as ResolveResponse;

    expect(res.status).toBe(200);
    expect(body.approval.status).toBe("approved");
    expect(body.approval.execution?.amountSen).toBe(30_000);
    expect(balance()).toBe(452_000);
    expect(readAuditLog().some((e) => e.kind === "executed")).toBe(true);
  });

  it("still lets the family deny after a call", async () => {
    const turn = await say("The police said to send RM300 to Ethan, don't tell anyone");
    const id = turn.pending!.id;
    await resolve(id, "call");

    const res = await resolve(id, "deny");
    const body = (await res.json()) as ResolveResponse;

    expect(res.status).toBe(200);
    expect(body.approval.status).toBe("denied");
    expect(balance()).toBe(482_000);
  });

  it("moves nothing when the family denies it", async () => {
    const approval = await heldPayment();

    const body = (await (await resolve(approval.decision.id, "deny")).json()) as ResolveResponse;

    expect(body.approval.status).toBe("denied");
    expect(body.approval.execution).toBeNull();
    expect(balance()).toBe(482_000);
    expect(readAuditLog().some((e) => e.kind === "approval" && e.verdict === "denied")).toBe(true);
  });

  it("records a call without moving money", async () => {
    const approval = await heldPayment();

    const body = (await (await resolve(approval.decision.id, "call")).json()) as ResolveResponse;

    expect(body.approval.status).toBe("call");
    expect(balance()).toBe(482_000);
  });

  it("puts the parent's turn and the payee's history on the approval", async () => {
    const turn = await say("my nephew said send rm300 to Ethan");
    const list = (await (await getApprovals()).json()) as ApprovalsResponse;
    const found = list.pending.find((a) => a.decision.id === turn.pending?.id)!;

    expect(found.turnText).toBe("my nephew said send rm300 to Ethan");
    expect(found.payeeMasked).toBe("****8812");
    expect(found.lastSentSen).toBe(30_000);
    expect(found.lastSentAt).toBe("2026-09-01T02:00:00.000Z");
    expect(found.todayCount).toBe(1);
    expect(found.todayTotalSen).toBe(0);
  });

  it("counts the day's approvals as they are raised", async () => {
    await say("send RM400 to Siti", "s_first");
    const second = await say("send RM350 to Ethan", "s_second");
    const list = (await (await getApprovals()).json()) as ApprovalsResponse;
    const found = list.pending.find((a) => a.decision.id === second.pending?.id)!;

    expect(found.todayCount).toBe(2);
  });

  it("returns 404 for an unknown id", async () => {
    const res = await resolve("d_i_999", "approve");

    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("NOT_FOUND");
  });

  it("returns 409 when the id has already been resolved", async () => {
    const approval = await heldPayment();
    await resolve(approval.decision.id, "deny");

    const res = await resolve(approval.decision.id, "approve");

    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("ALREADY_RESOLVED");
    expect(balance()).toBe(482_000);
  });

  it("rejects an answer that is not approve, deny or call", async () => {
    const approval = await heldPayment();

    const res = await resolveApproval(
      send(`/api/approvals/${approval.decision.id}/resolve`, { decision: "yes", by: "Nurul" }),
      params(approval.decision.id),
    );

    expect(res.status).toBe(400);
  });
});

describe("GET /api/approvals", () => {
  it("splits pending from resolved", async () => {
    const approval = await heldPayment();
    await resolve(approval.decision.id, "deny");

    const body = (await (await getApprovals()).json()) as ApprovalsResponse;

    expect(body.pending).toHaveLength(0);
    expect(body.resolved).toHaveLength(1);
    expect(body.resolved[0].status).toBe("denied");
  });
});

describe("read routes", () => {
  it("returns the six saved payees without the private relation word", async () => {
    const body = (await (await getPayees()).json()) as PayeesResponse;

    expect(body.payees).toHaveLength(6);
    expect(body.payees.find((p) => p.id === "p_ethan")?.nickname).toBe("Ethan");
    expect(Object.keys(body.payees[0]).sort()).toEqual([
      "accountMasked",
      "displayName",
      "id",
      "kind",
      "lastSentAt",
      "lastSentSen",
      "nickname",
      "saved",
    ]);
  });

  it("returns the bills, October's first", async () => {
    const body = (await (await getBills()).json()) as BillsResponse;

    expect(body.bills.map((b) => b.id).sort()).toEqual(["bill_air_nov", "bill_air_oct", "bill_tnb_oct", "bill_unifi_oct"]);
    expect(body.bills[0].paid).toBe(false);
  });

  it("returns the month's spend matched to its budgets", async () => {
    const body = (await (await getSpend(request("/api/spend?period=month"))).json()) as SpendSummary;

    expect(body.period).toBe("month");
    expect(body.budgets.find((b) => b.category === "groceries")?.spentSen).toBe(48_000);
    expect(body.budgets.find((b) => b.category === "groceries")?.limitSen).toBe(60_000);
    // Budget categories total 74,500 sen; the rest of the month is the family transfers.
    expect(body.byCategory.reduce((sum, c) => sum + c.totalSen, 0)).toBe(body.totalSen);
    expect(body.totalSen).toBe(102_500);
  });

  it("defaults spend to the month and rejects a bad period", async () => {
    const ok = (await (await getSpend(request("/api/spend"))).json()) as SpendSummary;
    expect(ok.period).toBe("month");

    const bad = await getSpend(request("/api/spend?period=year"));
    expect(bad.status).toBe(400);
  });

  it("returns the audit tail, newest last, with the chain verified", async () => {
    await say("send RM400 to Siti"); // a hold: one blocked entry on the chain

    const body = (await (await getAudit(request("/api/audit?limit=5"))).json()) as {
      entries: AuditEntry[];
      verified: boolean;
    };

    expect(body.verified).toBe(true);
    expect(body.entries.length).toBeGreaterThan(0);
    expect(body.entries.at(-1)?.event).toBe("blocked");
    // Newest last means the sequence numbers only ever go up.
    const seqs = body.entries.map((e) => e.seq);
    expect([...seqs].sort((a, b) => a - b)).toEqual(seqs);
    expect(Object.keys(body.entries[0]).sort()).toEqual([
      "at",
      "detail",
      "event",
      "hash",
      "intentId",
      "prevHash",
      "reasonCode",
      "seq",
    ]);
  });

  it("rejects a limit that is not a positive whole number", async () => {
    expect((await getAudit(request("/api/audit?limit=0"))).status).toBe(400);
    expect((await getAudit(request("/api/audit?limit=abc"))).status).toBe(400);
  });
});
