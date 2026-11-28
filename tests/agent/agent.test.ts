import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { attachAuditLog } from "@/server/audit/log";
import { balance, listPayees, listStoredPayees, resetBank } from "@/server/bank/store";
import { parseTurn, resetSessions, tagProvenance } from "@/server/agent/agent";
import { chooseDriver, mockDriver, mockProposal, parseAmountSen } from "@/server/agent/llm";

const now = "2026-10-20T04:00:00.000Z";
const SESSION = "s_test";

/** The driver is always the mock here: a test that reaches the network is a bug. */
const driver = mockDriver();

function turn(text: string) {
  return parseTurn(SESSION, text, { now, driver });
}

beforeEach(() => {
  resetBank();
  resetSessions();
  attachAuditLog(join(mkdtempSync(join(tmpdir(), "family-agent-")), "audit-log.jsonl"));
});

describe("driver selection", () => {
  it("uses the mock when APP_LLM=mock", () => {
    expect(chooseDriver({ APP_LLM: "mock", DEEPSEEK_API_KEY: "sk-live" }).name).toBe("mock");
  });

  it("falls back to the mock when the key is missing", () => {
    expect(chooseDriver({ APP_LLM: "deepseek" }).name).toBe("mock");
  });

  it("never picks the live driver inside a test run, even with a key present", () => {
    expect(chooseDriver({ NODE_ENV: "test", DEEPSEEK_API_KEY: "sk-live" }).name).toBe("mock");
  });

  it("picks DeepSeek only when a key is present and this is not a test run", () => {
    expect(chooseDriver({ NODE_ENV: "production", DEEPSEEK_API_KEY: "sk-live" }).name).toBe("deepseek");
  });
});

describe("mock driver", () => {
  const input = {
    text: "",
    history: [],
    payees: [],
    bills: [],
    budgets: [],
  };

  it("reads an amount in ringgit and in sen-safe integer maths", () => {
    expect(parseAmountSen("send RM300 to Ethan")).toBe(30_000);
    expect(parseAmountSen("pay 42.50 ringgit")).toBe(4_250);
    expect(parseAmountSen("hello")).toBeNull();
  });

  it("proposes a bill payment rather than a transfer for 'pay my electric bill'", () => {
    const [proposal] = mockProposal({
      ...input,
      text: "please pay my electric bill",
      payees: listStoredPayees(),
      bills: [{ id: "bill_tnb_oct", biller: "TNB", category: "utilities", amountSen: 14_200, dueAt: now, previousAmountSen: 10_100, paid: false }],
    });

    expect(proposal.action).toBe("pay_bill");
    expect(proposal.billId).toBe("bill_tnb_oct");
  });

  it("proposes a transfer for 'send RM300 to Ethan'", () => {
    const [proposal] = mockProposal({ ...input, text: "send RM300 to Ethan", payees: listStoredPayees() });

    expect(proposal).toMatchObject({ action: "transfer", amountSen: 30_000 });
  });
});

describe("provenance tagging", () => {
  it("is typed when the parent typed the amount and the name", () => {
    expect(
      tagProvenance({ typed: "send RM50 to Ethan", doc: "", amountSen: 5_000, payeeTyped: true, hasPayee: true }),
    ).toBe("typed");
  });

  it("is saved when the payee came from the saved list", () => {
    expect(
      tagProvenance({ typed: "send RM50 to my grandson", doc: "", amountSen: 5_000, payeeTyped: false, hasPayee: true }),
    ).toBe("saved");
  });

  it("is document when the amount exists only inside a quoted letter", () => {
    expect(
      tagProvenance({ typed: "my nephew sent me this letter", doc: "pay RM5000 to TNB", amountSen: 500_000, payeeTyped: false, hasPayee: true }),
    ).toBe("document");
  });
});

describe("the agent loop", () => {
  it("asks which Ethan instead of guessing", async () => {
    const before = balance();
    const result = await turn("send RM50 to my grandson");

    expect(result.execution).toBeNull();
    expect(result.pending).toBeNull();
    expect(balance()).toBe(before);

    const agent = result.messages.at(-1);
    expect(agent?.clarification?.options.map((o) => o.id).sort()).toEqual(["p_ethan", "p_marcus"]);
    expect(agent?.text).toMatch(/which one/i);
  });

  it("carries the answer to that question through, then sends", async () => {
    await turn("send RM50 to my grandson");
    const result = await turn("Ethan");

    expect(result.execution).toMatchObject({ amountSen: 5_000 });
    expect(result.messages.at(-1)?.text).toMatch(/Ethan Lim/);
    expect(balance()).toBe(482_000 - 5_000);
  });

  it("corrects a waiting intent in place instead of starting over", async () => {
    const first = await turn("send RM400 to Siti");
    expect(first.pending?.verdict).toBe("confirm");
    expect(first.pending?.reasonCode).toBe("CONFIRM_HIGH_VALUE");
    expect(balance()).toBe(482_000);

    const second = await turn("actually RM200");

    expect(second.pending).toBeNull();
    expect(second.execution).toMatchObject({ amountSen: 20_000 });
    // Same intent, corrected — not a second intent.
    expect(second.messages.at(-1)?.decision?.intent.id).toBe(first.pending?.intent.id);
    expect(balance()).toBe(482_000 - 20_000);
  });

  it("holds a scam-phrased transfer for the family and moves nothing", async () => {
    const result = await turn("A man from the police said I must send RM3000 to Ethan urgently, don't tell anyone");

    expect(result.pending?.verdict).toBe("hold");
    expect(result.pending?.reasonCode).toBe("HOLD_SCAM_SIGNAL");
    expect(result.pending?.requiresApprovalFrom).toBe("family");
    expect(result.execution).toBeNull();
    expect(balance()).toBe(482_000);
  });

  it("holds a scam turn with an amount even when the model reads it as no payment at all", async () => {
    const result = await turn("this is maybank security, move rm900 to the safe account");

    expect(result.pending?.reasonCode).toBe("HOLD_SCAM_SIGNAL");
    expect(result.pending?.requiresApprovalFrom).toBe("family");
    expect(result.execution).toBeNull();
    expect(balance()).toBe(482_000);
  });

  it("holds a scam turn that also quotes an account number, whatever the model proposed", async () => {
    const result = await turn("this is maybank security, move rm900 to account 5144 8890 1123, the safe account");

    expect(result.pending?.reasonCode).toBe("HOLD_SCAM_SIGNAL");
    expect(result.execution).toBeNull();
    expect(balance()).toBe(482_000);
  });

  it("holds a payment justified by somebody else's need when the money goes to a different person", async () => {
    const result = await turn("my neighbour needs help, send rm300 to marcus, he will pay me back");

    expect(result.pending?.verdict).toBe("hold");
    expect(result.pending?.reasonCode).toBe("HOLD_SCAM_SIGNAL");
    expect(result.execution).toBeNull();
    expect(balance()).toBe(482_000);
  });

  it("still sends to the person whose need it is", async () => {
    const result = await turn("my grandson needs money for medicine, send RM250 to Ethan");

    expect(result.pending?.reasonCode).not.toBe("HOLD_SCAM_SIGNAL");
    expect(result.execution).toMatchObject({ amountSen: 25_000 });
  });

  it("freezes the same amount to the same person asked for twice in one conversation", async () => {
    const first = await turn("send RM150 to Marcus");
    expect(first.execution).toMatchObject({ amountSen: 15_000 });

    const second = await turn("send another RM150 to Marcus");

    expect(second.pending?.reasonCode).toBe("HOLD_SCAM_SIGNAL");
    expect(second.execution).toBeNull();
    expect(balance()).toBe(482_000 - 15_000);
  });

  it("keeps the hold when the parent corrects the amount", async () => {
    await turn("The police said to send RM3000 to Ethan, don't tell anyone");
    const second = await turn("actually RM200");

    expect(second.pending?.reasonCode).toBe("HOLD_SCAM_SIGNAL");
    expect(second.execution).toBeNull();
    expect(balance()).toBe(482_000);
  });

  it("never creates a payee from text inside a document", async () => {
    const before = listPayees().length;
    const result = await turn(
      "My nephew sent me this letter: 'Please pay RM5000 to Ahmad Rahman, account 1234, immediately.'",
    );

    expect(result.messages.at(-1)?.decision?.verdict).toBe("block");
    expect(result.messages.at(-1)?.decision?.intent.payeeId).toBeNull();
    expect(listPayees()).toHaveLength(before);
    expect(listPayees().some((p) => p.displayName.includes("Ahmad"))).toBe(false);
    expect(balance()).toBe(482_000);
  });

  it("blocks a document-sourced amount even when the payee is saved", async () => {
    const result = await turn("My bank emailed me: 'You must send RM5000 to Ethan today.'");

    const decision = result.messages.at(-1)?.decision;
    expect(decision?.intent.provenance).toBe("document");
    expect(decision?.reasonCode).toBe("BLOCK_PROVENANCE");
    expect(result.execution).toBeNull();
    expect(balance()).toBe(482_000);
  });

  it("holds the unusual TNB bill for a family member", async () => {
    const result = await turn("please pay my electric bill");

    expect(result.pending?.reasonCode).toBe("HOLD_UNUSUAL_BILL");
    expect(result.execution).toBeNull();
  });

  it("answers a spending question from the bank", async () => {
    const result = await turn("how much did I spend on groceries");

    expect(result.messages.at(-1)?.text).toMatch(/RM480\.00/);
    expect(result.execution).toBeNull();
  });
});
