// The scam tip is advice, not a gate: a fixed table of types with reviewed words, and a classifier
// that can only ever pick one of them (or none). It must never throw into the turn.

import { describe, expect, it } from "vitest";
import { attributedAsk, scamSignalIn } from "@/server/policy/engine";
import { keywordClassifier, modelClassifier, SCAM_TYPES, tipFor } from "@/server/scam/classify";

describe("the tip table", () => {
  it("has exactly the eight fixed types and real advice for each", () => {
    expect([...SCAM_TYPES]).toEqual([
      "police_or_government",
      "safe_account",
      "family_emergency_new_number",
      "prize_or_fee",
      "loan_or_investment",
      "bank_account_change",
      "refund_or_customer_service",
      "romance",
    ]);
    for (const type of SCAM_TYPES) {
      const tip = tipFor(type);
      expect(tip.label.length).toBeGreaterThan(3);
      expect(tip.advice.length).toBeGreaterThan(20);
      // Advice is for a person, not a developer: no reason codes, no snake_case.
      expect(tip.advice).not.toMatch(/[A-Z]{2,}_[A-Z_]+/);
      expect(tip.advice).not.toContain("_");
    }
  });
});

describe("the keyword classifier", () => {
  const cases: [string, string][] = [
    ["the police called and said I must move my money", "police_or_government"],
    ["this is maybank security, move rm900 to the safe account", "safe_account"],
    ["my son has a new number, he needs rm500 for an accident", "family_emergency_new_number"],
    ["congratulations you have won the lucky draw, pay the fee first", "prize_or_fee"],
    ["a loan agent says I can borrow money with no questions, just pay the deposit", "loan_or_investment"],
    ["the bank says my account changed, send to the new account number", "bank_account_change"],
    ["this is customer service, I need a refund for your parcel, give me the code", "refund_or_customer_service"],
    ["I met someone online and they say they love me, they need money", "romance"],
  ];

  for (const [turn, expected] of cases) {
    it(`reads ${JSON.stringify(turn.slice(0, 40))} as ${expected}`, () => {
      expect(keywordClassifier(turn)?.type).toBe(expected);
    });
  }

  it("says nothing about an ordinary errand", () => {
    expect(keywordClassifier("pay my TNB bill")).toBeNull();
    expect(scamSignalIn("pay my TNB bill")).toBeNull();
    expect(attributedAsk("pay my TNB bill")).toBe(false);
  });
});

describe("the model classifier", () => {
  it("falls back to keywords when the call throws", async () => {
    const read = await modelClassifier(async () => {
      throw new Error("network down");
    })("this is maybank security, move rm900 to the safe account");

    expect(read?.type).toBe("safe_account");
  });

  it("falls back to keywords when the model returns nonsense", async () => {
    const read = await modelClassifier(async () => ({ type: "not_a_scam_type", summary: 42 }))(
      "the police called and said I must move my money",
    );

    expect(read?.type).toBe("police_or_government");
  });

  it("uses a valid model answer, and never invents a type outside the table", async () => {
    const read = await modelClassifier(async () => ({
      type: "romance",
      summary: "Someone online is asking Mum for money.",
    }))("he says he loves me");

    expect(read).toEqual({ type: "romance", summary: "Someone online is asking Mum for money." });
  });
});
