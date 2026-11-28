// The guardian's trail is what the family reads on the card. It must show every step it checked and
// never the raw reason code.

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HeldCard } from "@/components/family/HeldCard";
import type { Approval, GuardianReport } from "@/lib/contract";

const NOW = new Date("2026-10-21T09:05:00.000Z").getTime();

function text(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

const guardian: GuardianReport = {
  verdict: "raise",
  headline: "This payment does not match how you usually send money.",
  question: "Could you call Ethan before anything is sent?",
  trail: [
    { at: "2026-10-21T09:00:00.000Z", step: "Amount", finding: "odd", detail: "RM100.00 is five times the RM20.00 you usually send." },
    { at: "2026-10-21T09:00:00.000Z", step: "Paid before", finding: "ok", detail: "Ethan has been paid before." },
    { at: "2026-10-21T09:00:00.000Z", step: "Time of day", finding: "missing", detail: "There was no time to check." },
  ],
};

const approval: Approval = {
  decision: {
    id: "d_i_g1",
    verdict: "hold",
    reasonCode: "HOLD_GUARDIAN_STORY",
    reason: `${guardian.headline} ${guardian.question}`,
    intent: {
      id: "i_g1",
      action: "transfer",
      payeeId: "p_ethan",
      payeeName: "Ethan Lim",
      amountSen: 10_000,
      currency: "MYR",
      provenance: "typed",
      note: null,
    },
    requiresApprovalFrom: "family",
    decidedAt: "2026-10-21T09:00:00.000Z",
    guardian,
  },
  status: "pending",
  resolvedBy: null,
  resolvedAt: null,
  execution: null,
  guardian,
};

describe("the guardian card", () => {
  it("shows every trail step and its plain finding", () => {
    const shown = text(renderToStaticMarkup(<HeldCard approval={approval} now={NOW} onResolve={() => {}} />));

    for (const step of guardian.trail) {
      expect(shown).toContain(step.step);
      expect(shown).toContain(step.detail);
    }
    expect(shown).toContain(guardian.question);
  });

  it("labels the hold in plain words and never renders the raw reason code", () => {
    const shown = text(renderToStaticMarkup(<HeldCard approval={approval} now={NOW} onResolve={() => {}} />));

    expect(shown).toContain("The story does not add up");
    expect(shown).not.toContain("HOLD_GUARDIAN_STORY");
    expect(shown).not.toContain("Flagged by the gate");
  });
});
