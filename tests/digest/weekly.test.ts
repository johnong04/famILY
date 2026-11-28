// g4 — THE WEEKLY DIGEST. Three rules over the ledger, each line carrying the numbers it was built
// from, and one honest line when none of them fires. The digest reads the bank only: no chat text, no
// model, no wall clock.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEMO_NOW } from "@/server/bank/clock";
import { getBank, resetBank, type Transaction } from "@/server/bank/store";
import { buildDigest } from "@/server/digest/weekly";
import { GET as getDigest } from "@/server/routes/digest";

const NOW = "2026-10-21T09:00:00.000Z";
const QUIET = "Nothing this week went outside your usual pattern.";

/** A payment this week, so the rule sees it and the six months before it stay quiet. */
function payment(id: string, at: string, payeeId: string, merchant: string, amountSen: number, category = "family"): Transaction {
  return { id, at, merchant, category, amountSen, payeeId };
}

beforeEach(() => {
  resetBank();
});

afterEach(() => {
  delete process.env.FAMILY_NOW;
});

describe("a payee paid three times in a week", () => {
  it("names the payee, the count and the quiet history behind it", () => {
    getBank().transactions.push(
      payment("d_001", "2026-10-15T02:00:00.000Z", "p_siti", "Siti Nurhaliza", 5_000),
      payment("d_002", "2026-10-17T02:00:00.000Z", "p_siti", "Siti Nurhaliza", 5_000),
      payment("d_003", "2026-10-19T02:00:00.000Z", "p_siti", "Siti Nurhaliza", 5_000),
    );

    const digest = buildDigest(NOW);
    const line = digest.lines.find((l) => l.includes("Siti Nurhaliza"));

    expect(line).toBeDefined();
    expect(line).toContain("3 times this week");
    expect(line).toContain("none in the six months before");
    expect(digest.lines).not.toContain(QUIET);
  });
});

describe("a quiet week", () => {
  it("says so in one line and invents nothing", () => {
    getBank().transactions = [];

    const digest = buildDigest(NOW);

    expect(digest.lines).toEqual([QUIET]);
  });
});

describe("the other two rules", () => {
  it("flags a category at double its weekly average", () => {
    getBank().transactions = [
      // Four weeks of RM20 groceries before this week: a RM20 a week average.
      { id: "c_1", at: "2026-09-23T02:00:00.000Z", merchant: "Lotus's", category: "groceries", amountSen: 2_000 },
      { id: "c_2", at: "2026-09-30T02:00:00.000Z", merchant: "Lotus's", category: "groceries", amountSen: 2_000 },
      { id: "c_3", at: "2026-10-07T02:00:00.000Z", merchant: "Lotus's", category: "groceries", amountSen: 2_000 },
      { id: "c_4", at: "2026-10-14T02:00:00.000Z", merchant: "Lotus's", category: "groceries", amountSen: 2_000 },
      // This week: RM95, well past double.
      { id: "c_5", at: "2026-10-19T02:00:00.000Z", merchant: "Lotus's", category: "groceries", amountSen: 9_500 },
    ];

    const digest = buildDigest(NOW);

    expect(digest.lines.some((l) => l.startsWith("Spending on groceries"))).toBe(true);
    expect(digest.lines.find((l) => l.startsWith("Spending on groceries"))).toContain("RM95.00");
    expect(digest.lines).not.toContain(QUIET);
  });

  it("flags a payee whose first payment is this week", () => {
    getBank().payees.push({
      id: "p_new",
      displayName: "Aisyah Rahman",
      nickname: "Aisyah",
      kind: "person",
      accountMasked: "****7712",
      saved: true,
      lastSentSen: null,
      lastSentAt: null,
      relation: "niece",
    });
    getBank().transactions.push(payment("n_1", "2026-10-18T02:00:00.000Z", "p_new", "Aisyah Rahman", 4_000));

    const digest = buildDigest(NOW);
    const line = digest.lines.find((l) => l.includes("Aisyah Rahman"));

    expect(line).toContain("first time this week");
    expect(line).toContain("RM40.00");
  });
});

describe("the cap", () => {
  it("never returns more than five lines", () => {
    for (let i = 0; i < 8; i += 1) {
      const id = `p_${i}`;
      getBank().payees.push({
        id,
        displayName: `Person ${i}`,
        nickname: `P${i}`,
        kind: "person",
        accountMasked: "****0000",
        saved: true,
        lastSentSen: null,
        lastSentAt: null,
        relation: "friend",
      });
      getBank().transactions.push(payment(`t_${i}`, `2026-10-1${5 + (i % 4)}T02:00:00.000Z`, id, `Person ${i}`, 1_000));
    }

    expect(buildDigest(NOW).lines.length).toBeLessThanOrEqual(5);
    expect(buildDigest(NOW).lines.length).toBeGreaterThan(0);
  });
});

describe("GET /api/digest", () => {
  it("returns the lines and the demo clock, never the wall clock", async () => {
    const body = (await (await getDigest()).json()) as { asOf: string; lines: string[] };

    expect(body.asOf).toBe(DEMO_NOW);
    expect(body.lines.length).toBeGreaterThan(0);
    expect(Math.abs(Date.parse(body.asOf) - Date.now())).toBeGreaterThan(24 * 60 * 60 * 1000);
  });

  it("follows the clock the household is judged by", async () => {
    process.env.FAMILY_NOW = "2026-11-01T09:00:00.000Z";
    const body = (await (await getDigest()).json()) as { asOf: string };
    expect(body.asOf).toBe("2026-11-01T09:00:00.000Z");
  });
});
