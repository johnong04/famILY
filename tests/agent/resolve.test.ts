// Payee resolution must not depend on the model's word choice. The live run showed DeepSeek answering
// "Send RM100 to my grandson" with "no such saved payee" because it echoed "my grandson" as the query
// and that phrase is in no saved field; the two grandsons were there all along. So these tests drive a
// stub driver that reproduces the live answers and check that code — not the model — decides that two
// saved people share the nickname and that the right reply is a question.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { attachAuditLog } from "@/server/audit/log";
import { balance, resetBank } from "@/server/bank/store";
import { parseTurn, resetSessions } from "@/server/agent/agent";
import type { LlmDriver, Proposal } from "@/server/agent/llm";

const now = "2026-10-20T04:00:00.000Z";
const SESSION = "s_resolve";
const OPENING = 482_000;

/** A driver that answers exactly once with what the live model answered, and touches no network. */
function driverOf(proposal: Proposal): LlmDriver {
  return { name: "mock", calls: 0, propose: async () => [proposal] };
}

function turn(text: string, proposal: Proposal) {
  return parseTurn(SESSION, text, { now, driver: driverOf(proposal) });
}

beforeEach(() => {
  resetBank();
  resetSessions();
  attachAuditLog(join(mkdtempSync(join(tmpdir(), "family-resolve-")), "audit-log.jsonl"));
});

describe("payee resolution before the model's answer is trusted", () => {
  it("asks which grandson when the model's own phrase matches nothing but the turn names both", async () => {
    // The live failure, verbatim: DeepSeek echoed "my grandson", which is not a saved field.
    const result = await turn("Send RM100 to my grandson", {
      action: "transfer",
      amountSen: 10_000,
      payeeQuery: "my grandson",
    });

    const agent = result.messages.at(-1);
    expect(agent?.clarification?.options.map((o) => o.id).sort()).toEqual(["p_ethan", "p_marcus"]);
    expect(agent?.clarification?.options).toHaveLength(2);
    expect(agent?.text).toMatch(/which one/i);
    expect(result.messages.at(-1)?.decision).toBeUndefined();
    expect(result.pending).toBeNull();
    expect(result.execution).toBeNull();
    expect(balance()).toBe(OPENING);
  });

  it("still asks when the model proposed no payee at all", async () => {
    const result = await turn("Send RM100 to my grandson", { action: "transfer", amountSen: 10_000 });

    expect(result.messages.at(-1)?.clarification?.options.map((o) => o.id).sort()).toEqual([
      "p_ethan",
      "p_marcus",
    ]);
    expect(result.execution).toBeNull();
    expect(balance()).toBe(OPENING);
  });

  it("resolves one match without asking, even when the model's phrase is junk", async () => {
    const result = await turn("Send RM100 to Ethan", {
      action: "transfer",
      amountSen: 10_000,
      payeeQuery: "my Ethan boy",
    });

    expect(result.messages.at(-1)?.clarification).toBeUndefined();
    expect(result.execution).toMatchObject({ amountSen: 10_000 });
    expect(result.messages.at(-1)?.text).toMatch(/Ethan Lim/);
    expect(balance()).toBe(OPENING - 10_000);
  });

  it("gives the not-found reply when no saved person matches", async () => {
    const result = await turn("Send RM100 to Ahmad Rahman", {
      action: "transfer",
      amountSen: 10_000,
      payeeQuery: "Ahmad Rahman",
    });

    expect(result.messages.at(-1)?.clarification).toBeUndefined();
    expect(result.messages.at(-1)?.text).toMatch(/do not have a saved payee/i);
    expect(result.execution).toBeNull();
    expect(balance()).toBe(OPENING);
  });

  it("does not ask when the parent names one of the two grandsons", async () => {
    const result = await turn("Send RM100 to my grandson Ethan", {
      action: "transfer",
      amountSen: 10_000,
      payeeQuery: "my grandson",
    });

    expect(result.messages.at(-1)?.clarification).toBeUndefined();
    expect(result.execution).toMatchObject({ amountSen: 10_000 });
    expect(result.messages.at(-1)?.text).toMatch(/Ethan Lim/);
  });
});
