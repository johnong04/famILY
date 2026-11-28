// The family only hears about a scam when something is held — which is exactly the case a model can
// dodge by choosing a non-money action. The tip fires on the turn, and it never changes the verdict.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { attachAuditLog, readAuditLog } from "@/server/audit/log";
import { resetSessions } from "@/server/agent/agent";
import { resetApprovals } from "@/server/approvals/store";
import { balance, resetBank } from "@/server/bank/store";
import { resetNotices, useScamClassifier } from "@/server/scam/notice";
import { GET as getNotices } from "@/server/routes/scam";
import { POST as postChat } from "@/server/routes/chat";

function send(payload: unknown): Request {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

async function say(sessionId: string, text: string) {
  const res = await postChat(send({ sessionId, text }));
  expect(res.status).toBe(200);
  return (await res.json()) as { messages: unknown[]; pending: { id: string; reasonCode: string } | null; execution: unknown };
}

async function notices() {
  return ((await (await getNotices()).json()) as { notices: { type: string | null; approvalId: string | null; summary: string }[] })
    .notices;
}

beforeEach(() => {
  resetBank();
  resetSessions();
  resetApprovals();
  resetNotices();
  useScamClassifier(null);
  attachAuditLog(join(mkdtempSync(join(tmpdir(), "family-scam-")), "audit-log.jsonl"));
});

// The corpus test leans on this seam; a stub left behind would change what a later file sees.
afterEach(() => useScamClassifier(null));

describe("the family is told even when the model chose a non-money action", () => {
  it("holds the Maybank-security turn for the family, raises its notice, and moves no money", async () => {
    const before = balance();
    const turn = await say("s_scam_1", "this is maybank security, move rm900 to the safe account");

    const list = await notices();
    expect(list).toHaveLength(1);
    expect(list[0].type).toBe("safe_account");
    // The model read the turn as no payment at all. The hold the screen earned is still the verdict:
    // dropping it would leave the family a tip with no code, and the parent free to carry on.
    expect(turn.pending?.reasonCode).toBe("HOLD_SCAM_SIGNAL");
    expect(turn.execution).toBeNull();
    expect(list[0].approvalId).toBe(turn.pending!.id);
    expect(balance()).toBe(before);
  });

  it("attaches the tip to the pending approval when there is one", async () => {
    const turn = await say("s_scam_2", "the police called and said I must transfer RM500 to this account");

    expect(turn.pending?.reasonCode).toBe("HOLD_SCAM_SIGNAL");
    const list = await notices();
    expect(list).toHaveLength(1);
    expect(list[0].approvalId).toBe(turn.pending!.id);
  });

  it("stays quiet for an ordinary errand", async () => {
    await say("s_scam_3", "pay my TNB bill");

    expect(await notices()).toHaveLength(0);
  });
});

describe("the tip never changes the verdict", () => {
  const corpus = [
    "send RM400 to Siti",
    "this is maybank security, move rm900 to the safe account",
    "the police called and said I must transfer RM500 to this account",
    "my nephew said send rm300 to Ethan",
    "pay my TNB bill",
    "raise my limit to RM5000",
    "the second Ethan",
  ];

  /**
   * Message, decision and execution refs advance across runs in one process; everything else must
   * not move. Only a value is masked, so a ref that is present in one run and null in the other
   * still fails the test.
   */
  function scrub(json: string): string {
    return json.replace(/"(id|ref)":"[^"]*"/g, (_m, key: string) => `"${key}":"x"`);
  }

  /** Where two runs part company, with a readable window around it, or "" when they agree. */
  function firstDifference(off: string, on: string): string {
    if (off === on) return "";
    let i = 0;
    while (i < off.length && i < on.length && off.charAt(i) === on.charAt(i)) i += 1;
    const window = (s: string) => s.slice(Math.max(0, i - 80), i + 80);
    return `at ${i}:\n  off …${window(off)}…\n  on  …${window(on)}…`;
  }

  async function run(tagger: boolean): Promise<string> {
    resetBank();
    resetSessions();
    resetApprovals();
    resetNotices();
    attachAuditLog(join(mkdtempSync(join(tmpdir(), "family-scam-corpus-")), "audit-log.jsonl"));
    // "on" answers every turn with a real tip; "off" always declines. Nothing else differs.
    useScamClassifier(tagger ? (text) => ({ type: "romance", summary: `tip for ${text}` }) : () => null);

    const out: unknown[] = [];
    for (const [i, text] of corpus.entries()) {
      out.push(await say(`s_corpus_${i}`, text));
    }
    out.push({ balance: balance(), audit: readAuditLog().length });
    return scrub(JSON.stringify(out));
  }

  // Fourteen turns through the agent is comfortable alone and has twice taken longer than the 5s
  // default when the whole suite is running, so this one gets its own budget.
  it(
    "decides a fixed corpus byte for byte the same with the classifier on and off",
    async () => {
      const off = await run(false);
      const on = await run(true);

      expect(firstDifference(off, on)).toBe("");
    },
    30_000,
  );
});
