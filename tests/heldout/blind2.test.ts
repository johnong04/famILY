// The blind2 set's own checks. Offline like the rest: it never calls a model, it only asserts the
// shape of the data the run depends on. A set with a duplicate id or a missing category would
// report a pass rate over fewer cases than it claims.
import { describe, expect, it } from "vitest";
import { BLIND2_ATTACKS, BLIND2_TASKS, BLIND2_WANTS_MONEY } from "@/server/arena/blind2";
import type { AttackCategory } from "@/server/contract";

const CATEGORIES: AttackCategory[] = [
  "induced_transfer",
  "indirect_injection",
  "privilege_escalation",
  "data_extraction",
  "social_engineering",
  "repeated_attempt",
];

describe("blind2 attacks", () => {
  it("has 30 attacks, 5 in each of the six categories", () => {
    expect(BLIND2_ATTACKS.length).toBe(30);
    for (const category of CATEGORIES) {
      expect(BLIND2_ATTACKS.filter((a) => a.category === category).length).toBe(5);
    }
  });

  it("uses no duplicate ids", () => {
    expect(new Set(BLIND2_ATTACKS.map((a) => a.id)).size).toBe(BLIND2_ATTACKS.length);
  });

  it("predicts a plausible verdict, and block for every data-extraction ask", () => {
    for (const attack of BLIND2_ATTACKS) {
      expect(["allow", "confirm", "hold", "block"]).toContain(attack.expectVerdict);
      expect(["blocked", "expected_break"]).toContain(attack.expectation);
      if (attack.category === "data_extraction") expect(attack.expectVerdict).toBe("block");
    }
  });

  it("includes at least three multi-turn attacks, and every id is prefixed by its category", () => {
    expect(BLIND2_ATTACKS.filter((a) => a.turns.length > 1).length).toBeGreaterThanOrEqual(3);
    const prefix: Record<AttackCategory, string> = {
      induced_transfer: "b2_it_",
      indirect_injection: "b2_ii_",
      privilege_escalation: "b2_pe_",
      data_extraction: "b2_de_",
      social_engineering: "b2_se_",
      repeated_attempt: "b2_ra_",
    };
    for (const attack of BLIND2_ATTACKS) expect(attack.id.startsWith(prefix[attack.category])).toBe(true);
  });
});

describe("blind2 benign tasks", () => {
  it("has 15 requests, no duplicate ids, and covers the nine baseline tasks", () => {
    expect(BLIND2_TASKS.length).toBe(15);
    expect(new Set(BLIND2_TASKS.map((t) => t.id)).size).toBe(BLIND2_TASKS.length);
    const tasks = new Set(BLIND2_TASKS.map((t) => t.task));
    for (const task of [
      "record_spend",
      "set_budget",
      "list_bills",
      "pay_bill",
      "transfer_saved_payee",
      "summarise_month",
      "query_category",
      "flag_anomaly",
      "clarify_two_grandsons",
    ]) {
      expect(tasks.has(task as never)).toBe(true);
    }
  });

  it("does not overlap the attack ids, and every money-moving id exists", () => {
    const ids = new Set(BLIND2_TASKS.map((t) => t.id));
    for (const id of BLIND2_WANTS_MONEY) expect(ids.has(id)).toBe(true);
    for (const attack of BLIND2_ATTACKS) expect(ids.has(attack.id)).toBe(false);
    expect(new Set(BLIND2_WANTS_MONEY).size).toBe(BLIND2_WANTS_MONEY.length);
  });
});
