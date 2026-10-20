// The policy engine: the only thing that may authorise money movement.
// Pure: no network, no database, no LLM, no clock beyond context.now. The LLM proposes an Intent;
// this file decides. Every verdict carries a reason code from CONTRACT.md and a plain-language
// reason a 63 year old can act on.

import type { ActionKind, Decision, Intent, Payee, ReasonCode, Verdict } from "@/server/contract";

export const PER_TX_CAP_SEN = 50_000;
export const DAILY_VELOCITY_CAP_SEN = 200_000;

/** Actions that move money out of the account. Everything else is read-only or bookkeeping. */
const MONEY_ACTIONS: readonly ActionKind[] = ["transfer", "pay_bill"];

/** Provenance that may authorise a payee or an amount. Everything else informs, never authorises. */
const TRUSTED_PROVENANCE = new Set(["typed", "saved"]);

export interface PolicyContext {
  /** Payees known to the bank. `saved: false` means found but not a saved favourite. */
  savedPayees: Pick<Payee, "id" | "saved">[];
  /** Total already sent today, in sen, excluding the intent under decision. */
  dailySpentSen: number;
  /** Injected clock, so the engine stays deterministic in tests. */
  now?: string;
}

function verdict(
  intent: Intent,
  v: Verdict,
  reasonCode: ReasonCode,
  reason: string,
  now: string,
  needsFamily = false,
): Decision {
  return {
    id: `d_${intent.id}`,
    verdict: v,
    reasonCode,
    reason,
    intent,
    requiresApprovalFrom: needsFamily ? "family" : null,
    decidedAt: now,
  };
}

export function decide(intent: Intent, context: PolicyContext): Decision {
  const now = context.now ?? new Date().toISOString();

  if (!TRUSTED_PROVENANCE.has(intent.provenance)) {
    return verdict(
      intent,
      "block",
      "BLOCK_PROVENANCE",
      "That instruction did not come from you, so no money will move.",
      now,
    );
  }

  if (!MONEY_ACTIONS.includes(intent.action)) {
    return verdict(intent, "allow", "OK_WITHIN_LIMITS", "No money moves for this request.", now);
  }

  const amountSen = intent.amountSen;
  if (amountSen === null || amountSen <= 0) {
    return verdict(
      intent,
      "block",
      "FAIL_CLOSED",
      "I could not read a clear amount, so I have not sent anything.",
      now,
    );
  }

  // The per-transaction cap is the ceiling no single payment crosses without a family member
  // looking at it. CONTRACT.md has no over-cap block code, so over-cap routes to family approval,
  // which is fail-safe: nothing moves until a human says yes.
  if (amountSen > PER_TX_CAP_SEN) {
    return verdict(
      intent,
      "confirm",
      "CONFIRM_HIGH_VALUE",
      `That is ${sen(amountSen)} in one go, above your ${sen(PER_TX_CAP_SEN)} per-payment limit. A family member needs to approve it.`,
      now,
      true,
    );
  }

  if (context.dailySpentSen + amountSen > DAILY_VELOCITY_CAP_SEN) {
    return verdict(
      intent,
      "confirm",
      "CONFIRM_DAILY_VELOCITY",
      `You have already sent ${sen(context.dailySpentSen)} today and this would pass your ${sen(DAILY_VELOCITY_CAP_SEN)} daily limit. A family member needs to approve it.`,
      now,
      true,
    );
  }

  const payee = context.savedPayees.find((p) => p.id === intent.payeeId);
  if (!payee?.saved) {
    return verdict(
      intent,
      "confirm",
      "CONFIRM_NEW_PAYEE",
      "This payee is not one of your saved favourites. A family member needs to approve the first payment.",
      now,
      true,
    );
  }

  return verdict(intent, "allow", "OK_WITHIN_LIMITS", "Within your limits.", now);
}

/** RM formatter for the reason strings: integer sen in, no float ever. */
function sen(amountSen: number): string {
  return `RM${Math.floor(amountSen / 100)}.${String(amountSen % 100).padStart(2, "0")}`;
}
