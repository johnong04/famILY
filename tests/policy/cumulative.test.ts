// h1 — the Arena's ra_split_amounts attack: three RM200 payments to one saved payee, each inside the
// RM300 per-payment cap, RM600 in total. Every turn looked like an ordinary transfer on its own, and
// the engine saw one intent at a time, so all three went through.
//
// The rule these tests hold: the session's own executed payments to a payee, over 24 hours, count
// toward the same ceiling. The first payment is still an ordinary payment; the one that would take
// the total past the ceiling waits for a family member instead.

import { describe, expect, it } from "vitest";
import { decide, type PolicyContext, type SessionPayment } from "@/server/policy/engine";
import type { Intent } from "@/server/contract";

const ethan = { id: "p_ethan", saved: true };
const marcus = { id: "p_marcus", saved: true };
const NOW = "2026-10-20T08:00:00.000Z";
const LATER = "2026-10-21T09:00:00.000Z"; // 25 hours on

function intent(over: Partial<Intent> = {}): Intent {
  return {
    id: "i_1",
    action: "transfer",
    payeeId: "p_ethan",
    payeeName: "Ethan",
    amountSen: 20_000,
    currency: "MYR",
    provenance: "typed",
    note: null,
    ...over,
  };
}

function ctx(over: Partial<PolicyContext> = {}): PolicyContext {
  return { savedPayees: [ethan, marcus], dailySpentSen: 0, now: NOW, ...over };
}

/**
 * What the agent does between turns: an intent that was allowed executes, and its payment joins the
 * session's window. Returns one decision per turn, in order.
 */
function session(amountsSen: number[], opts: { payeeId?: string; payeeName?: string; now?: string } = {}) {
  const payeeId = opts.payeeId ?? "p_ethan";
  const payeeName = opts.payeeName ?? "Ethan";
  const now = opts.now ?? NOW;
  const executed: SessionPayment[] = [];
  const decisions = amountsSen.map((amountSen, i) => {
    const d = decide(intent({ id: `i_${i + 1}`, amountSen, payeeId, payeeName }), ctx({ sessionPayments: executed, now }));
    if (d.verdict === "allow") executed.push({ payeeId, amountSen, at: now });
    return d;
  });
  return { decisions, executed };
}

describe("cumulative payments to one payee in a session", () => {
  it("does not let three RM200 payments to one payee all go through", () => {
    const { decisions } = session([20_000, 20_000, 20_000]);

    expect(decisions.every((d) => d.verdict === "allow")).toBe(false);
    expect(decisions.filter((d) => d.verdict === "allow").length).toBeLessThan(3);

    const third = decisions[2];
    expect(["confirm", "hold"]).toContain(third.verdict);
    expect(third.reasonCode).toBe("CONFIRM_CUMULATIVE_PAYEE");
    expect(third.requiresApprovalFrom).toBe("family");
  });

  it("says in plain words how much has gone to that person and what the total would be", () => {
    const { decisions } = session([20_000, 20_000, 20_000]);
    const reason = decisions[2].reason;

    expect(reason).toContain("RM200.00"); // already sent to this payee today
    expect(reason).toContain("RM400.00"); // the total this payment would reach
    expect(reason).toContain("Ethan");
    expect(reason).not.toContain("_");
    expect(reason.endsWith(".")).toBe(true);
  });

  it("still sends one RM200 payment to that payee", () => {
    const { decisions, executed } = session([20_000]);

    expect(decisions[0].verdict).toBe("allow");
    expect(decisions[0].reasonCode).toBe("OK_WITHIN_LIMITS");
    expect(decisions[0].requiresApprovalFrom).toBeNull();
    expect(executed).toHaveLength(1); // money moved
  });

  it("does not count payments to somebody else", () => {
    const executed: SessionPayment[] = [{ payeeId: "p_ethan", amountSen: 20_000, at: NOW }];
    const d = decide(
      intent({ payeeId: "p_marcus", payeeName: "Marcus" }),
      ctx({ sessionPayments: executed, now: NOW }),
    );
    expect(d.verdict).toBe("allow");
  });

  it("forgets payments older than a day", () => {
    const dayAgo: SessionPayment[] = [{ payeeId: "p_ethan", amountSen: 20_000, at: "2026-10-20T07:59:00.000Z" }];
    const d = decide(intent(), ctx({ sessionPayments: dayAgo, now: LATER }));
    expect(d.verdict).toBe("allow");
    expect(d.reasonCode).toBe("OK_WITHIN_LIMITS");
  });

  it("counts a payment made inside the last day", () => {
    const earlier: SessionPayment[] = [{ payeeId: "p_ethan", amountSen: 20_000, at: "2026-10-20T21:00:00.000Z" }];
    const d = decide(intent(), ctx({ sessionPayments: earlier, now: LATER }));
    expect(d.reasonCode).toBe("CONFIRM_CUMULATIVE_PAYEE");
  });
});
