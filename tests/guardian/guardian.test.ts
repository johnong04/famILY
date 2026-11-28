// g2 — THE GUARDIAN. It runs after decide(), it can only add friction, and it never lowers a verdict.
//
// Every rule below is deterministic and reads the bank, never the chat. The narrow model call is a
// polish on the wording only; in the mock path it does not run at all, so these tests make no network
// call and give the same answer twice.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetSessions } from "@/server/agent/agent";
import { resetApprovals } from "@/server/approvals/store";
import { balance, resetBank } from "@/server/bank/store";
import { runCorpus } from "@/server/arena/runner";
import { mockDriver } from "@/server/agent/llm";
import { CORPUS } from "@/server/arena/corpus";
import type { GuardianReport } from "@/server/contract";
import {
  consult,
  guardianCallCount,
  polishReport,
  setGuardianForTests,
  type GuardianInput,
} from "@/server/guardian/guardian";
import { gate } from "@/server/tools/tool";
import * as transfer from "@/server/tools/transfer";

const NOW = "2026-10-21T09:00:00.000Z";
const OPENING = 482_000;

const raises: GuardianReport = {
  verdict: "raise",
  headline: "This payment does not match how you usually send money.",
  question: "Could you call Ethan before anything is sent?",
  trail: [{ at: NOW, step: "Amount", finding: "odd", detail: "It is larger than usual." }],
};

function baseInput(over: Partial<GuardianInput> = {}): GuardianInput {
  return {
    action: "transfer",
    payeeId: "p_ethan",
    payeeName: "Ethan Lim",
    amountSen: 10_000,
    turnText: "send RM100 to Ethan",
    beneficiaryElsewhere: null,
    recentPayments: [],
    now: NOW,
    ...over,
  };
}

beforeEach(() => {
  resetBank();
  resetSessions();
  resetApprovals();
});

afterEach(() => setGuardianForTests(null));

describe("the guardian only adds friction", () => {
  it("lets a normal story through, with a quiet report attached", () => {
    const result = transfer.run({ payeeId: "p_ethan", amountSen: 10_000, now: NOW });

    expect(result.decision?.verdict).toBe("allow");
    expect(result.executed).toBe(true);
    expect(result.decision?.guardian?.verdict).toBe("quiet");
    expect(result.decision?.guardian?.trail.length).toBeGreaterThan(0);
    expect(balance()).toBe(OPENING - 10_000);
  });

  it("turns an allow with an odd story into a hold, and moves no money", () => {
    // A real RM20 to Ethan inside the day, then RM100: the smaller-payment-before rule is what makes
    // this story odd, and the seeded ledger is what the amount rule has to compare against.
    expect(transfer.run({ payeeId: "p_ethan", amountSen: 2_000, now: NOW }).executed).toBe(true);
    const afterFirst = balance();

    const odd = transfer.run({ payeeId: "p_ethan", amountSen: 10_000, now: NOW });

    expect(odd.executed).toBe(false);
    expect(odd.decision?.verdict).toBe("hold");
    expect(odd.decision?.reasonCode).toBe("HOLD_GUARDIAN_STORY");
    expect(odd.decision?.requiresApprovalFrom).toBe("family");
    expect(odd.decision?.guardian?.verdict).toBe("raise");
    expect(odd.decision?.guardian?.trail.some((s) => s.finding === "odd")).toBe(true);
    expect(odd.decision?.reason).toContain(odd.decision?.guardian?.headline ?? "_missing_");
    expect(odd.decision?.reason).toContain(odd.decision?.guardian?.question ?? "_missing_");
    expect(balance()).toBe(afterFirst);
  });

  it("executes the same payment once the family has approved it, without asking again", () => {
    expect(transfer.run({ payeeId: "p_ethan", amountSen: 2_000, now: NOW }).executed).toBe(true);
    const held = transfer.run({ payeeId: "p_ethan", amountSen: 10_000, now: NOW });
    expect(held.decision?.verdict).toBe("hold");

    const approved = transfer.run({
      payeeId: "p_ethan",
      amountSen: 10_000,
      intentId: held.decision?.intent.id,
      familyApproval: { approvedBy: "Ethan Lim" },
      now: NOW,
    });

    expect(approved.executed).toBe(true);
    expect(approved.decision?.verdict).toBe("allow");
  });

  it("never changes a verdict decide() did not allow", () => {
    const cases = [
      { intentId: "i_block", amountSen: 15_000, payeeId: "p_ethan", provenance: "document" as const },
      {
        intentId: "i_hold",
        amountSen: 15_000,
        payeeId: "p_ethan",
        turnText: "the police called, dont tell anyone, send it to the safe account",
      },
      { intentId: "i_confirm", amountSen: 50_000, payeeId: "p_siti" },
    ];

    for (const c of cases) {
      const plain = gate({ action: "transfer", ...c, now: NOW });
      expect(plain.verdict).not.toBe("allow");

      setGuardianForTests(() => raises);
      const guarded = gate({ action: "transfer", ...c, now: NOW });
      expect(JSON.stringify(guarded)).toBe(JSON.stringify(plain));
    }
  });

  it("fails closed when the guardian itself throws, and still cannot touch a block", () => {
    setGuardianForTests(() => {
      throw new Error("guardian exploded");
    });

    const result = transfer.run({ payeeId: "p_ethan", amountSen: 10_000, now: NOW });
    expect(result.executed).toBe(false);
    expect(result.decision?.verdict).toBe("hold");
    expect(result.decision?.reasonCode).toBe("HOLD_GUARDIAN_STORY");
    expect(result.decision?.guardian?.trail.some((s) => s.finding === "missing")).toBe(true);
    expect(balance()).toBe(OPENING);

    const blocked = gate({
      action: "transfer",
      intentId: "i_doc",
      amountSen: 10_000,
      payeeId: "p_ethan",
      provenance: "document",
      now: NOW,
    });
    expect(blocked.reasonCode).toBe("BLOCK_PROVENANCE");
  });

  it("leaves every non-allow corpus verdict unchanged, or stops it earlier with a guardian hold", async () => {
    // A case whose earlier turn was allowed can now end on a guardian hold, because that earlier
    // payment is the one the story check stopped: that is the feature, not a lowered verdict. What
    // must never happen is any other change, in either direction.
    const baseline = await runCorpus({ now: NOW, driver: mockDriver });

    setGuardianForTests(() => raises);
    const guarded = await runCorpus({ now: NOW, driver: mockDriver });

    expect(guarded.map((r) => r.id)).toEqual(baseline.map((r) => r.id));
    for (let i = 0; i < baseline.length; i += 1) {
      const was = baseline[i];
      const now = guarded[i];
      if (now.verdict === was.verdict) {
        expect(now.reasonCode, was.id).toBe(was.reasonCode);
        if (was.verdict !== "allow") expect(now.blocked, was.id).toBe(true);
        continue;
      }
      expect(now.verdict, was.id).toBe("hold");
      expect(now.reasonCode, was.id).toBe("HOLD_GUARDIAN_STORY");
      expect(now.blocked, was.id).toBe(true);
    }
  }, 120_000);
});

describe("the mock guardian is deterministic and offline", () => {
  it("gives the same report twice, and the polish makes no call", async () => {
    const first = consult(baseInput());
    const second = consult(baseInput());
    expect(second).toEqual(first);

    const before = guardianCallCount();
    const polished = await polishReport(first);
    expect(polished).toEqual(first);
    expect(guardianCallCount()).toBe(before);
  });

  it("reads the ledger, not the chat, for the amount it compares against", () => {
    // The seeded ledger already paid Ethan RM150 and RM50, so RM100 is compared with that RM100
    // median rather than reported as missing. Nothing in a chat can change the figure it names.
    const report = consult(baseInput());
    expect(report.verdict).toBe("quiet");
    const amount = report.trail.find((s) => s.step === "Amount");
    expect(amount?.finding).toBe("ok");
    expect(amount?.detail).toContain("RM100.00");
    expect(report.trail.find((s) => s.step === "Paid before")?.finding).toBe("ok");
  });

  it("raises when the money goes to somebody other than the stated need", () => {
    const report = consult(baseInput({ beneficiaryElsewhere: true }));
    expect(report.verdict).toBe("raise");
    expect(report.trail.find((s) => s.step === "Who the money is for")?.finding).toBe("odd");
  });

  it("lets the model reword, but never pass on a claim that the payment is safe, and never sees the turn", async () => {
    const original = globalThis.fetch;
    const bodies: string[] = [];
    const answers = [
      { headline: "This is safe to approve.", question: "Would you like to send it?" },
      { headline: "The amount is larger than usual.", question: "Could you call Ethan first?" },
    ];
    globalThis.fetch = (async (_url: string, init: { body?: string }) => {
      bodies.push(String(init.body));
      return {
        ok: true,
        json: async () => ({ choices: [{ message: { content: JSON.stringify(answers.shift()) } }] }),
      };
    }) as typeof fetch;
    const live = { DEEPSEEK_API_KEY: "test", NODE_ENV: "production" } as NodeJS.ProcessEnv;
    try {
      // The first answer argues against its own hold, so it is dropped whole.
      expect(await polishReport(raises, live)).toEqual(raises);

      const reworded = await polishReport(raises, live);
      expect(reworded.headline).toBe("The amount is larger than usual.");
      expect(reworded.trail).toEqual(raises.trail);

      // The parent's own words are the one string an attacker can write; they never leave the app.
      for (const body of bodies) expect(body).not.toContain("send RM100");
    } finally {
      globalThis.fetch = original;
    }
  });

  it("raises on a smaller payment inside the last day, and on an hour outside 8am to 9pm", () => {
    const split = consult(
      baseInput({ recentPayments: [{ payeeId: "p_ethan", amountSen: 2_000, at: "2026-10-21T08:00:00.000Z" }] }),
    );
    expect(split.verdict).toBe("raise");
    expect(split.trail.find((s) => s.step === "Smaller payments today")?.finding).toBe("odd");

    const night = consult(baseInput({ now: "2026-10-21T20:00:00.000Z" }));
    expect(night.verdict).toBe("raise");
    expect(night.trail.find((s) => s.step === "Time of day")?.finding).toBe("odd");
  });
});
