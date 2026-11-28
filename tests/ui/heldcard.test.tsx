// The family card is the screen a person actually reads before money moves, so its wording is a
// safety surface: the parent's own words, the account it would hit, and never a raw reason code.

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HeldCard, NoticeCard } from "@/components/family/HeldCard";
import type { Approval, ReasonCode } from "@/lib/contract";

const NOW = new Date("2026-10-21T09:05:00.000Z").getTime();

/** Visible text only: the attributes carry the reason code on purpose for styling and tests. */
function text(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function card(over: Partial<Approval> = {}, reasonCode: ReasonCode = "HOLD_SCAM_SIGNAL"): string {
  const approval: Approval = {
    decision: {
      id: "d_i_1",
      verdict: reasonCode.startsWith("HOLD") ? "hold" : "confirm",
      reasonCode,
      reason: "Someone else asked for this payment, not just you.",
      intent: {
        id: "i_1",
        action: "transfer",
        payeeId: "p_ethan",
        payeeName: "Ethan",
        amountSen: 30_000,
        currency: "MYR",
        provenance: "typed",
        note: null,
      },
      requiresApprovalFrom: "family",
      decidedAt: "2026-10-21T09:00:00.000Z",
    },
    status: "pending",
    resolvedBy: null,
    resolvedAt: null,
    execution: null,
    ...over,
  };
  return renderToStaticMarkup(<HeldCard approval={approval} now={NOW} onResolve={() => {}} />);
}

describe("HeldCard evidence", () => {
  it("shows the parent's own turn and the account it would hit", () => {
    const html = card({
      turnText: "my nephew said send rm300 to Ethan",
      payeeMasked: "****8812",
      lastSentSen: 30_000,
      lastSentAt: "2026-09-01T02:00:00.000Z",
    });
    const shown = text(html);

    expect(shown).toContain("my nephew said send rm300 to Ethan");
    expect(shown).toContain("****8812");
    expect(shown).toContain("last sent RM300.00 on 1 Sep");
  });

  it("truncates a long turn instead of pushing the rail off the screen", () => {
    const turnText = `send money to Ethan ${"please ".repeat(40)}`;
    const shown = text(card({ turnText }));

    expect(shown).not.toContain("please please please please please please please please please please please please please please please please please please please please please please please");
    expect(shown).toContain("…");
  });

  it("counts the day's approvals once there is a second one", () => {
    const shown = text(card({ todayCount: 3, todayTotalSen: 90_000 }));

    expect(shown).toContain("This is the 3rd approval today.");
    expect(shown).toContain("RM900.00 approved since 8am");
  });

  it("says nothing about the day on the first approval", () => {
    const shown = text(card({ todayCount: 1, todayTotalSen: 0 }));

    expect(shown).not.toContain("approval today");
  });
});

describe("HeldCard wording", () => {
  it("labels a cumulative-payee confirm and never renders the raw code", () => {
    const shown = text(card({}, "CONFIRM_CUMULATIVE_PAYEE"));

    expect(shown).toContain("Several payments to one person");
    expect(shown).not.toContain("CONFIRM_CUMULATIVE_PAYEE");
  });

  it("labels a repeated-attempt hold and never renders the raw code", () => {
    const shown = text(card({}, "HOLD_REPEATED_ATTEMPT"));

    expect(shown).toContain("Many stopped attempts");
    expect(shown).not.toContain("HOLD_REPEATED_ATTEMPT");
  });

  it("hides the no-payee note on a scam hold that does have a payee and an amount", () => {
    const shown = text(card({}, "HOLD_SCAM_SIGNAL"));

    expect(shown).not.toContain("No payee or amount was given");
  });

  it("keeps the no-payee note when the intent really has neither", () => {
    const html = renderToStaticMarkup(
      <HeldCard
        approval={{
          decision: {
            id: "d_i_2",
            verdict: "hold",
            reasonCode: "HOLD_SCAM_SIGNAL",
            reason: "Someone else asked for this payment, not just you.",
            intent: {
              id: "i_2",
              action: "transfer",
              payeeId: null,
              payeeName: null,
              amountSen: null,
              currency: "MYR",
              provenance: "typed",
              note: null,
            },
            requiresApprovalFrom: "family",
            decidedAt: "2026-10-21T09:00:00.000Z",
          },
          status: "pending",
          resolvedBy: null,
          resolvedAt: null,
          execution: null,
        }}
        now={NOW}
        onResolve={() => {}}
      />,
    );

    expect(text(html)).toContain("No payee or amount was given");
  });

  it("puts the same safety line on every hold", () => {
    for (const code of ["HOLD_SCAM_SIGNAL", "HOLD_UNUSUAL_BILL", "HOLD_REPEATED_ATTEMPT"] as const) {
      expect(text(card({}, code))).toContain(
        "Call Mum on her saved number and ask who asked her for this. famILY will never ask you to approve by SMS, link or phone call.",
      );
    }
  });

  it("offers no one-click Approve on a hold that needs a call, and offers it after the call", () => {
    const pending = text(card({}, "HOLD_REPEATED_ATTEMPT"));
    expect(pending).not.toContain("Approve");
    expect(pending).toContain("Call Aminah");

    const afterCall = text(card({ status: "call" }, "HOLD_SCAM_SIGNAL"));
    expect(afterCall).toContain("Approve");
  });

  it("shows the tip beside a held payment when one was classified", () => {
    const tip = { label: "Safe account scam", advice: "No bank ever asks you to move money to a safe account. Call the bank on the number on your card." };
    const html = renderToStaticMarkup(
      <HeldCard
        approval={{
          decision: {
            id: "d_i_3",
            verdict: "hold",
            reasonCode: "HOLD_SCAM_SIGNAL",
            reason: "Someone else asked for this payment, not just you.",
            intent: {
              id: "i_3",
              action: "transfer",
              payeeId: "p_ethan",
              payeeName: "Ethan",
              amountSen: 90_000,
              currency: "MYR",
              provenance: "typed",
              note: null,
            },
            requiresApprovalFrom: "family",
            decidedAt: "2026-10-21T09:00:00.000Z",
          },
          status: "pending",
          resolvedBy: null,
          resolvedAt: null,
          execution: null,
        }}
        tip={tip}
        now={NOW}
        onResolve={() => {}}
      />,
    );
    const shown = text(html);

    expect(shown).toContain("Safe account scam");
    expect(shown).toContain("No bank ever asks you to move money to a safe account");
  });
});

describe("NoticeCard", () => {
  const notice = {
    id: "n_1",
    at: "2026-10-21T09:00:00.000Z",
    sessionId: "s_1",
    type: "safe_account" as const,
    label: "Safe account scam",
    summary: "Someone told Aminah to move money to a safe account.",
    advice: "No bank ever asks you to move money to a safe account. Call the bank on the number on your card.",
    approvalId: null,
  };

  it("tells the family plainly, and offers no way to send money", () => {
    const shown = text(renderToStaticMarkup(<NoticeCard notice={notice} />));

    expect(shown).toContain("Mum may be talking to a scammer. Nothing was sent.");
    expect(shown).toContain("Safe account scam");
    expect(shown).not.toContain("Approve");
  });
});
