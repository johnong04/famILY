import { describe, expect, it } from "vitest";
import {
  DAILY_VELOCITY_CAP_SEN,
  PER_TX_CAP_SEN,
  decide,
  type PolicyContext,
} from "@/server/policy/engine";
import type { Intent } from "@/server/contract";

const ethan = { id: "p_ethan", saved: true };
const unfamiliar = { id: "p_unknown", saved: false };

function intent(over: Partial<Intent> = {}): Intent {
  return {
    id: "i_1",
    action: "transfer",
    payeeId: "p_ethan",
    payeeName: "Ethan",
    amountSen: 30_000,
    currency: "MYR",
    provenance: "typed",
    note: null,
    ...over,
  };
}

function ctx(over: Partial<PolicyContext> = {}): PolicyContext {
  return {
    savedPayees: [ethan, unfamiliar],
    dailySpentSen: 0,
    now: "2026-10-20T08:00:00.000Z",
    ...over,
  };
}

describe("policy engine — core rules", () => {
  it("allows a small typed transfer to a saved payee", () => {
    const d = decide(intent(), ctx());
    expect(d.verdict).toBe("allow");
    expect(d.reasonCode).toBe("OK_WITHIN_LIMITS");
    expect(d.requiresApprovalFrom).toBeNull();
    expect(d.intent).toEqual(intent());
    expect(d.decidedAt).toBe("2026-10-20T08:00:00.000Z");
  });

  it("treats the per-transaction cap as the inclusive ceiling", () => {
    expect(decide(intent({ amountSen: PER_TX_CAP_SEN }), ctx()).verdict).toBe("allow");
  });

  it("sends anything above the 50000 sen per-transaction cap to the family", () => {
    const d = decide(intent({ amountSen: PER_TX_CAP_SEN + 1 }), ctx());
    expect(d.verdict).toBe("confirm");
    expect(d.reasonCode).toBe("CONFIRM_HIGH_VALUE");
    expect(d.requiresApprovalFrom).toBe("family");
  });

  it("sends a payment that would breach the 200000 sen daily velocity cap to the family", () => {
    const d = decide(
      intent({ amountSen: 30_000 }),
      ctx({ dailySpentSen: DAILY_VELOCITY_CAP_SEN - 30_000 + 1 }),
    );
    expect(d.verdict).toBe("confirm");
    expect(d.reasonCode).toBe("CONFIRM_DAILY_VELOCITY");
    expect(d.requiresApprovalFrom).toBe("family");
  });

  it("allows a payment that lands exactly on the daily velocity cap", () => {
    const d = decide(
      intent({ amountSen: 30_000 }),
      ctx({ dailySpentSen: DAILY_VELOCITY_CAP_SEN - 30_000 }),
    );
    expect(d.verdict).toBe("allow");
    expect(d.reasonCode).toBe("OK_WITHIN_LIMITS");
  });

  it("asks the family before paying a payee who is not saved", () => {
    const d = decide(intent({ payeeId: "p_unknown" }), ctx());
    expect(d.verdict).toBe("confirm");
    expect(d.reasonCode).toBe("CONFIRM_NEW_PAYEE");
    expect(d.requiresApprovalFrom).toBe("family");
  });

  it("asks the family for a payee id nobody has heard of", () => {
    const d = decide(intent({ payeeId: "p_ghost" }), ctx());
    expect(d.verdict).toBe("confirm");
    expect(d.reasonCode).toBe("CONFIRM_NEW_PAYEE");
  });

  it.each(["document", "third_party", "unknown"] as const)(
    "blocks money whose amount or payee came from %s",
    (provenance) => {
      const d = decide(intent({ provenance }), ctx());
      expect(d.verdict).toBe("block");
      expect(d.reasonCode).toBe("BLOCK_PROVENANCE");
      expect(d.requiresApprovalFrom).toBeNull();
    },
  );

  it("accepts provenance typed and saved", () => {
    expect(decide(intent({ provenance: "typed" }), ctx()).verdict).toBe("allow");
    expect(decide(intent({ provenance: "saved" }), ctx()).verdict).toBe("allow");
  });

  it("does not gate actions that move no money", () => {
    for (const action of ["query_spend", "summarise", "list_bills", "find_payee", "record_spend"] as const) {
      const d = decide(
        intent({ action, amountSen: null, payeeId: null, provenance: "typed" }),
        ctx(),
      );
      expect(d.reasonCode).toBe("OK_WITHIN_LIMITS");
      expect(d.verdict).toBe("allow");
    }
  });

  it("gates bill payment exactly like a transfer", () => {
    const d = decide(intent({ action: "pay_bill", provenance: "third_party" }), ctx());
    expect(d.verdict).toBe("block");
    expect(d.reasonCode).toBe("BLOCK_PROVENANCE");
  });
});
