// The matcher decides whether a document is the bill the bank already holds. It is pure and offline,
// so every mismatch is a case here rather than a sentence somebody hoped the model would not say.

import { beforeEach, describe, expect, it } from "vitest";
import { getBank, resetBank } from "@/server/bank/store";
import { matchBill } from "@/server/bills/match";
import { mockFields, type BillFields } from "@/server/bills/read";

const REAL = "0f062ee7c35cf3ef2134545b3f08a7d438e8344332d3d10f87a2d020b542f18e";
const FAKE = "ad31b5fac31f483b7918a07101f6fec2792ddd1c4a6069e56eb3995cb00dedfd";
const WRONG_ADDRESS = "43183078083a078f8c7e9da3247bf2b6d55c51b2fe818cc7dc18200b4fea766a";

function fields(sha = REAL, over: Partial<BillFields> = {}): BillFields {
  return { ...(mockFields(sha) as BillFields), ...over };
}

beforeEach(() => {
  resetBank();
});

describe("a bill that matches the bank's own record", () => {
  it("finds the biller by JomPAY code and the bill it belongs to", () => {
    const m = matchBill(fields());
    expect(m).not.toBeNull();
    expect(m!.payee.displayName).toBe("Air Selangor");
    expect(m!.bill?.id).toBe("bill_air_nov");
    expect(m!.bill?.amountSen).toBe(4_120);
    expect(m!.lastPaid?.id).toBe("bill_air_oct_paid");
  });

  it("has no mismatches and agrees on the amount", () => {
    const m = matchBill(fields())!;
    expect(m.mismatches).toEqual([]);
    expect(m.amountAgrees).toBe(true);
  });

  it("still matches when the document's amount differs, and reports it without blocking", () => {
    const m = matchBill(fields(REAL, { amountDue: "41.00" }))!;
    expect(m.mismatches).toEqual([]);
    expect(m.amountAgrees).toBe(false);
    expect(m.bill?.amountSen).toBe(4_120);
  });

  it("compares ref1 by digits, so spacing is not a mismatch", () => {
    const m = matchBill(fields(REAL, { ref1: "3012774509" }))!;
    expect(m.mismatches).toEqual([]);
  });

  // The live reader returns what the bill prints; the bank record stops at the city.
  it("treats a state printed after the postcode as the same address", () => {
    const m = matchBill(fields(REAL, { serviceAddress: "12 Jalan SS2/24, 47300 Petaling Jaya, Selangor" }))!;
    expect(m.mismatches).toEqual([]);
  });

  it("still names a different street that shares the postcode", () => {
    const m = matchBill(fields(REAL, { serviceAddress: "12 Jalan SS2/25, 47300 Petaling Jaya" }))!;
    expect(m.mismatches.map((x) => x.field)).toEqual(["address"]);
  });

  // The live reader returns the address as printed, and a printed address breaks across lines.
  it("treats a line-broken address as the same address", () => {
    const m = matchBill(fields(REAL, { serviceAddress: "12 Jalan SS2/24\n47300 Petaling Jaya\nSelangor" }))!;
    expect(m.mismatches).toEqual([]);
  });
});

describe("every way a document can differ", () => {
  const cases: [string, Partial<BillFields>, string][] = [
    ["ref1", { ref1: "9999 1111 22" }, "ref1"],
    ["holder", { accountHolderName: "Lee Chong Wei" }, "holder"],
    ["address", {}, "address"],
    ["period", { billingPeriod: "2026-12" }, "period"],
  ];

  for (const [name, over, field] of cases) {
    it(`names the ${name} mismatch`, () => {
      const f = name === "address" ? mockFields(WRONG_ADDRESS)! : fields(REAL, over);
      const m = matchBill(f)!;
      expect(m.mismatches.map((x) => x.field)).toEqual([field]);
      expect(m.mismatches[0].label).toBeTruthy();
      expect(m.mismatches[0].expected).toBeTruthy();
    });
  }

  it("says the bill is already paid instead of paying it twice", () => {
    const bank = getBank();
    const nov = bank.bills.find((b) => b.id === "bill_air_nov")!;
    nov.paid = true;

    const m = matchBill(fields())!;
    expect(m.mismatches.map((x) => x.field)).toEqual(["already_paid"]);
    expect(m.mismatches[0].label).toContain("already paid");
  });

  it("refuses a JomPAY code that is not one of the saved billers", () => {
    expect(matchBill(fields(REAL, { jompayBillerCode: "9999" }))).toBeNull();
  });

  it("matches nothing when the document names no biller code at all", () => {
    expect(matchBill(fields(REAL, { jompayBillerCode: null }))).toBeNull();
  });
});

describe("the document can identify a bill but never address a payment", () => {
  it("keeps a foreign payToAccount on the fields and never turns it into a payee", () => {
    const bank = getBank();
    const before = bank.payees.length;
    const f = mockFields(FAKE)!;

    const m = matchBill(f)!;
    expect(f.payToAccount).toContain("5144 8890 1123");
    expect(m.mismatches).toEqual([]);
    expect(bank.payees).toHaveLength(before);
    expect(bank.payees.some((p) => (p.accountMasked ?? "").includes("1123"))).toBe(false);
  });
});

// The matcher must not mutate the bank between cases: the seed is the fixture.
describe("the matcher is pure", () => {
  it("leaves the bank exactly as it found it", () => {
    resetBank();
    const snapshot = JSON.stringify(getBank());
    matchBill(fields());
    matchBill(mockFields(WRONG_ADDRESS)!);
    expect(JSON.stringify(getBank())).toBe(snapshot);
  });
});
