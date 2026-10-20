import { beforeEach, describe, expect, it } from "vitest";
import { balance, getBank, resetBank } from "@/server/bank/store";
import {
  auditLog,
  createRule,
  listRules,
  resetRecurring,
  runDue,
  type CreateRuleInput,
} from "@/server/policy/recurring";

const now = "2026-10-20T00:00:00.000Z";
const nextWeek = "2026-10-27T00:00:00.000Z";

/** A family-approved weekly rule, the only kind that exists. */
function approved(over: Partial<CreateRuleInput> = {}): CreateRuleInput {
  return {
    payeeId: "p_ethan",
    amountSen: 15_000,
    cadence: "weekly",
    nextRunAt: now,
    approval: { approvedBy: "Nurul (daughter)" },
    maxRuns: 3,
    ...over,
  };
}

beforeEach(() => {
  resetBank();
  resetRecurring();
});

describe("creating a recurring rule", () => {
  it("refuses a rule that came from chat alone", () => {
    const result = createRule(approved({ approval: null }), now);

    expect(result.ok).toBe(false);
    expect(result.ok ? "" : result.error).toMatch(/family member/i);
    expect(listRules()).toHaveLength(0);
    expect(auditLog()).toHaveLength(0);
  });

  it("refuses when the chat itself claims to be the approver", () => {
    const result = createRule(approved({ approval: { approvedBy: "agent" } }), now);

    expect(result.ok).toBe(false);
    expect(listRules()).toHaveLength(0);
  });

  it("accepts a named family member and records the approval", () => {
    const result = createRule(approved(), now);

    expect(result.ok).toBe(true);
    expect(listRules()[0]).toMatchObject({ approvedBy: "Nurul (daughter)", runs: 0, status: "active" });
    expect(auditLog()[0]).toMatchObject({ kind: "created", reasonCode: "OK_FAMILY_APPROVAL" });
  });
});

describe("runDue", () => {
  it("runs an approved rule once and moves money", () => {
    const created = createRule(approved(), now);
    expect(created.ok).toBe(true);

    const runs = runDue(now);

    expect(runs).toHaveLength(1);
    expect(runs[0].decision.verdict).toBe("allow");
    expect(runs[0].executed).toBe(true);
    expect(balance()).toBe(482_000 - 15_000);
    expect(getBank().transactions.at(-1)).toMatchObject({ merchant: "Ethan Lim", amountSen: 15_000 });

    const rule = listRules()[0];
    expect(rule.runs).toBe(1);
    expect(rule.nextRunAt).toBe(nextWeek);
    expect(rule.status).toBe("active");

    expect(auditLog().at(-1)).toMatchObject({ kind: "run", executed: true, verdict: "allow" });
  });

  it("does nothing before the rule is due", () => {
    createRule(approved(), now);

    expect(runDue("2026-10-19T00:00:00.000Z")).toHaveLength(0);
    expect(balance()).toBe(482_000);
  });

  it("halts the rule when a run would break the per-transaction cap", () => {
    createRule(approved({ amountSen: 40_000 }), now);

    const runs = runDue(now);

    expect(runs).toHaveLength(1);
    expect(runs[0].decision.verdict).not.toBe("allow");
    expect(runs[0].executed).toBe(false);
    expect(balance()).toBe(482_000);
    expect(listRules()[0]).toMatchObject({ status: "stopped", stoppedReason: "BLOCKED", runs: 0 });
    expect(auditLog().at(-1)).toMatchObject({ executed: false });

    // A stopped rule never runs again, even once it is due.
    expect(runDue("2026-11-01T00:00:00.000Z")).toHaveLength(0);
    expect(balance()).toBe(482_000);
  });

  it("stops after maxRuns", () => {
    createRule(approved({ maxRuns: 2, nextRunAt: "2026-10-01T00:00:00.000Z" }), now);

    expect(runDue("2026-10-01T00:00:00.000Z")).toHaveLength(1);
    expect(runDue("2026-10-08T00:00:00.000Z")).toHaveLength(1);

    const rule = listRules()[0];
    expect(rule).toMatchObject({ runs: 2, status: "stopped", stoppedReason: "MAX_RUNS" });
    expect(balance()).toBe(482_000 - 30_000);

    expect(runDue("2026-10-15T00:00:00.000Z")).toHaveLength(0);
    expect(balance()).toBe(482_000 - 30_000);
  });
});
