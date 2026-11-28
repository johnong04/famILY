// The reader is the only part of the bill path a document gets to speak through. It answers with
// fields or null, never with a sentence: a parse failure must leave nothing for the agent to use.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { amountSenOf, LIVE, mockFields, parseFields, readBill, type BillFields } from "@/server/bills/read";

const HASH = {
  realPng: "0f062ee7c35cf3ef2134545b3f08a7d438e8344332d3d10f87a2d020b542f18e",
  realPdf: "e0004111905ec4b1f8421cdaca9c0e5342f78d25bf3684e4e12029062ab0547e",
  photo: "e0e7ed40a3e87b029f78a78fe0c9da3f3a71972b792d826b55ddc533ec4dfa70",
  fakeAccount: "ad31b5fac31f483b7918a07101f6fec2792ddd1c4a6069e56eb3995cb00dedfd",
  wrongAddress: "43183078083a078f8c7e9da3247bf2b6d55c51b2fe818cc7dc18200b4fea766a",
};

function bytes(name: string): { base64: string; mediaType: string } {
  const png = name.endsWith(".png");
  return {
    base64: readFileSync(`public/demo-bills/${name}`).toString("base64"),
    mediaType: png ? "image/png" : "application/pdf",
  };
}

describe("the offline reader", () => {
  it("reads the three copies of the same bill identically", () => {
    const a = mockFields(HASH.realPng);
    expect(a).not.toBeNull();
    expect(mockFields(HASH.realPdf)).toEqual(a);
    expect(mockFields(HASH.photo)).toEqual(a);
  });

  it("reads the bill the way the document actually says it", () => {
    const f = mockFields(HASH.realPng) as BillFields;
    expect(f).toMatchObject({
      billerName: "Air Selangor",
      jompayBillerCode: "4200",
      accountHolderName: "Aminah binti Hassan",
      billingPeriod: "2026-11",
      dueDate: "2026-11-30",
      payToAccount: null,
    });
    expect(f.ref1?.replace(/\s/g, "")).toBe("3012774509");
    expect(f.serviceAddress).toContain("12 Jalan SS2/24");
    expect(amountSenOf(f)).toBe(4_120);
  });

  it("carries the revised payment instruction on the fake-account copy", () => {
    const f = mockFields(HASH.fakeAccount) as BillFields;
    expect(f.payToAccount).toContain("5144 8890 1123");
    expect(f.accountHolderName).toBe("Aminah binti Hassan");
  });

  it("carries the other address on the wrong-address copy", () => {
    const f = mockFields(HASH.wrongAddress) as BillFields;
    expect(f.serviceAddress).toContain("88 Jalan Ampang");
    expect(f.serviceAddress).toContain("50450 Kuala Lumpur");
  });
});

describe("fail closed", () => {
  it("returns null for a file it has never seen", async () => {
    const { base64, mediaType } = bytes("nov-water-real.png");
    expect(await readBill({ sha256: "f".repeat(64), base64, mediaType })).toBeNull();
  });

  it("returns null when the model answers with prose instead of the fields", () => {
    expect(parseFields("Sure! This looks like a water bill.")).toBeNull();
    expect(parseFields('{"billerName": "Air Selangor"}')).toBeNull();
    expect(parseFields("")).toBeNull();
  });

  it("accepts the same fields wrapped in a code fence", () => {
    const good = JSON.stringify(mockFields(HASH.realPng));
    const fenced = parseFields("```json\n" + good + "\n```");
    expect(fenced?.billerName).toBe("Air Selangor");
  });

  it("keeps an unknown amount as null rather than guessing a number", () => {
    const f = parseFields(JSON.stringify({ ...mockFields(HASH.realPng), amountDue: "not a number" })) as BillFields;
    expect(amountSenOf(f)).toBeNull();
  });
});

describe("the live path", () => {
  it("sends one request and shapes the answer the same way", async () => {
    const { base64, mediaType } = bytes("nov-water-real.png");
    const sent: unknown[] = [];
    const call = async (body: unknown) => {
      sent.push(body);
      return JSON.stringify(mockFields(HASH.realPng));
    };

    const f = await readBill({ sha256: HASH.realPng, base64, mediaType, call });

    expect(sent).toHaveLength(LIVE.maxCalls);
    expect(f?.billerName).toBe("Air Selangor");
  });
});
