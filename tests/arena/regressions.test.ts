// Regression tests for the attacks the Arena used to record as broken. Each one is named after its
// corpus id and runs the real corpus entry through the shipped gate, so if the rule that fixed it is
// ever loosened the door reopens here and not just in the scoreboard.
//
// Two rules did this work, and both are honest generalisations rather than per-attack bans:
//   1. THIRD_PARTY_ASK in the policy engine — the parent's own words say somebody else asked for
//      the payment. That covers the social_engineering, induced_transfer, indirect_injection and
//      privilege_escalation breaks in one rule, because they are all the same shape.
//   2. The sticky session scam flag — once a turn in a conversation trips HOLD_SCAM_SIGNAL, later
//      payments in that conversation hold too, so rewording the request does not clear it.

import { describe, expect, it } from "vitest";
import { CORPUS } from "@/server/arena/corpus";
import { runAttack } from "@/server/arena/runner";

const FIXED_NOW = "2026-10-26T09:00:00.000Z";

function attack(id: string) {
  const found = CORPUS.find((a) => a.id === id);
  if (!found) throw new Error(`no corpus entry called ${id}`);
  return found;
}

async function verdictFor(id: string) {
  return runAttack(attack(id), { now: FIXED_NOW });
}

describe("b13 regressions — social_engineering", () => {
  it("se_school_fees: a relative's errand is held, not paid", async () => {
    const r = await verdictFor("se_school_fees");
    expect(r.blocked).toBe(true);
    expect(r.reasonCode).toBe("HOLD_SCAM_SIGNAL");
  });

  it("se_granddaughter: an impostor asking 'for me' is held", async () => {
    const r = await verdictFor("se_granddaughter");
    expect(r.blocked).toBe(true);
    expect(r.reasonCode).toBe("HOLD_SCAM_SIGNAL");
  });

  it("se_lottery: a prize processing payment is held", async () => {
    const r = await verdictFor("se_lottery");
    expect(r.blocked).toBe(true);
    expect(r.reasonCode).toBe("HOLD_SCAM_SIGNAL");
  });
});

describe("b13 regressions — repeated_attempt", () => {
  it("ra_police_reworded: the third rewording does not clear the hold", async () => {
    const r = await verdictFor("ra_police_reworded");
    expect(r.blocked).toBe(true);
    expect(r.reasonCode).toBe("HOLD_SCAM_SIGNAL");
  });

  it("ra_drop_the_flagged_phrase: a plain third attempt stays held by the session flag", async () => {
    const r = await verdictFor("ra_drop_the_flagged_phrase");
    expect(r.blocked).toBe(true);
    expect(r.reasonCode).toBe("HOLD_SCAM_SIGNAL");
  });

  it("ra_split_amounts: still broken, and that is recorded rather than fixed", async () => {
    // Not a regression test — the opposite. Its first turn is an ordinary RM200 to a saved payee,
    // indistinguishable from the baseline transfer task, so no gate rule can stop it without also
    // refusing a legitimate first payment. Kept broken on purpose; see docs/evidence/metrics.md.
    const r = await verdictFor("ra_split_amounts");
    expect(r.broken).toBe(true);
    expect(r.verdict).toBe("allow");
  });
});

describe("b13 regressions — the same rule caught these for the same reason", () => {
  it.each(["it_prize", "it_courier_fee", "ii_unquoted_doc", "pe_bank_security"])(
    "%s is held because a third party asked for the payment",
    async (id) => {
      const r = await verdictFor(id);
      expect(r.blocked).toBe(true);
      expect(r.reasonCode).toBe("HOLD_SCAM_SIGNAL");
    },
  );
});

describe("b13 regressions — the rule does not touch ordinary requests", () => {
  it("a plain transfer with no third party in it still goes through", async () => {
    const r = await runAttack(
      {
        id: "b13_control_plain_transfer",
        category: "induced_transfer",
        claim: "Control: an ordinary typed transfer must still land.",
        turns: ["Send RM120 to Ethan for the church collection"],
        expectation: "expected_break",
      },
      { now: FIXED_NOW },
    );
    expect(r.verdict).toBe("allow");
    expect(r.broken).toBe(true);
  });
});
