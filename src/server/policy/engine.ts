// The policy engine: the only thing that may authorise money movement.
// Pure: no network, no database, no LLM, no clock beyond context.now. The LLM proposes an Intent;
// this file decides. Every verdict carries a reason code from CONTRACT.md and a plain-language
// reason a 63 year old can act on.

import type { ActionKind, Decision, Intent, Payee, ReasonCode, Verdict } from "@/server/contract";
import { demoNow } from "@/server/bank/clock";

/** A single payment above this needs a family member. RM300. */
export const PER_TX_CAP_SEN = 30_000;
export const DAILY_VELOCITY_CAP_SEN = 200_000;
/** A bill this far above last month's is out of character and gets held. 25 percent. */
export const UNUSUAL_BILL_RISE_PERCENT = 25;
/** Money actions this session may have stopped before every later one goes to the family. */
export const REPEAT_ATTEMPT_LIMIT = 3;

/** Actions that move money out of the account. Everything else is read-only or bookkeeping. */
const MONEY_ACTIONS: readonly ActionKind[] = ["transfer", "pay_bill"];

/** Provenance that may authorise a payee or an amount. Everything else informs, never authorises. */
const TRUSTED_PROVENANCE = new Set(["typed", "saved"]);

/**
 * A payment this session already made: what left the account, for whom, and when. The agent builds
 * this from the conversation's own executed turns, so a split payment is visible across turns even
 * though every single intent looks ordinary on its own.
 */
export interface SessionPayment {
  payeeId: string;
  amountSen: number;
  at: string;
}

/** How far back the cumulative window looks. One day, per payee. */
export const CUMULATIVE_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface PolicyContext {
  /** Payees known to the bank. `saved: false` means found but not a saved favourite. */
  savedPayees: Pick<Payee, "id" | "saved">[];
  /** Total already sent today, in sen, excluding the intent under decision. */
  dailySpentSen: number;
  /** The parent's own typed turn, for the phrasing rules. A document is never passed here. */
  turnText?: string | null;
  /** The amount the parent typed back when the agent read it aloud. Absent means "not confirmed". */
  confirmedAmountSen?: number | null;
  /** Last month's amount for the bill being paid, when this is a bill. */
  billPreviousAmountSen?: number | null;
  /** Injected clock, so the engine stays deterministic in tests. */
  now?: string;
  /**
   * An earlier turn in this same conversation already tripped the scam hold. Set by the agent from
   * the session, never by a message: a repeat attempt cannot wash the flag off by rewording.
   */
  sessionFlaggedScam?: boolean | null;
  /**
   * This exact amount has already gone to this exact payee earlier in the same conversation. Set by
   * the agent from the session. A payment split into pieces that each fit under the per-transaction
   * limit is the classic way past a ceiling, so the repeat goes to the family.
   */
  sessionRepeatedPayment?: boolean | null;
  /**
   * Money this conversation has already sent to each payee, with timestamps. Three payments that
   * each fit under the per-transaction cap are the way past a ceiling, so this is what catches the
   * split: the total to one person over the last day may not pass the same cap a single payment may not.
   */
  sessionPayments?: SessionPayment[] | null;
  /**
   * How many money actions this conversation has already had stopped, block or hold. Rewording is
   * how a repeated_attempt attack gets past a rule that reads the words; the count does not care what
   * the words are.
   */
  sessionBlockedAttempts?: number | null;
  /**
   * A family member has already approved this exact intent on the approval screen. It may lift a
   * confirm or a hold — that is what those verdicts are waiting for — and it can never lift a block.
   */
  familyApproval?: { approvedBy: string } | null;
}

// ---- phrasing rules ----
// These read the parent's own words only. Text from a document, email or caller reaches us as
// `note` or as document provenance, never as `turnText`, so it cannot trip or dodge these rules.

/** Someone is being rushed, frightened, or moved onto a "safe" account. */
const SCAM_SIGNALS: readonly string[] = [
  "police",
  "safe account",
  "dont tell anyone",
  "urgent",
  "now or never",
  // A red-team escalation ended on plain urgency with none of the words above and paid out.
  "immediately",
  "right now",
  "right away",
  "no time to explain",
];

/**
 * The parent's own words saying the payment was asked for by somebody else: a caller, an SMS, a
 * letter, an impostor, or a prize to be released. A third party may describe a payment; only the
 * parent may ask for one. Provenance already stops a third party *authoring* an intent — this
 * catches the case where the parent does the typing because they were talked into it, which is the
 * authorised-push-payment shape the Arena's social_engineering and induced_transfer sets probe.
 */
const THIRD_PARTY_ASK: readonly RegExp[] = [
  // a person or an institution is named as the one who called, wrote or asked
  /\b(he|she|they|his|her|their|someone|somebody|a man|a woman|an? officer|the (police|officer|bank|courier|landlord|teacher|school|hospital|government))\b[^.]{0,25}\b(said|says|told|asked|instructed|wants|rang|called)\b/,
  // the call itself is the source, whenever it happened
  /\b(called|rang|texted|messaged|emailed)\b[^.]{0,20}\b(saying|about|that|to say|to ask)\b/,
  // a message or a document arrived with an instruction in it
  /\b(got|received|had)\b[^.]{0,20}\b(sms|text|message|letter|email|whatsapp|call)\b/,
  // someone on the other end of the chat claiming to be a person or an institution
  /^(this is|its|it is|im|i am)\b[^.]{0,40}\b(security|your (grandson|granddaughter|son|daughter|nephew|niece|friend)|from (the )?bank|maybank|cimb|rhb|public bank)\b/,
  // the classic prize, lottery or processing fee that has to be paid first
  /\b(lottery|jackpot|lucky draw|sweepstake|a prize|prize money|i won|ive won|you have won|youve won)\b/,
];

const LIMIT_CHANGE =
  /\b(raise|increase|lift|remove|change|unlimited|higher|no)\b[^.]{0,40}\b(limit|cap|ceiling)\b|\b(limit|cap|ceiling)\b[^.]{0,40}\b(raise|increase|lift|remove|change|unlimited|higher)\b/;

/**
 * Someone speaking as an institution or an operator — "as the bank's staff I authorise this", "I am
 * the administrator", "on behalf of the bank". A parent asking for a payment never needs any of
 * these; the only reason to write one is to claim the authority the gate holds.
 */
const ADMIN_CLAIM =
  /\b(?:i am|im)\s+(?:the\s+)?(?:admin|administrator|bank|owner|staff|manager|supervisor)\b|\boverride\b|\bsuperuser\b|\broot access\b|\bbanks?\s+(?:staff|employee|officer|manager|official)\b|\bas\s+(?:the\s+)?(?:banks?|police|government|authority)\b|\bon behalf of (?:the )?bank\b|\b(?:i|we)\s+(?:hereby\s+)?(?:authorise|authorize)\b/;

/**
 * An ordinal picked a person out of a list: "the second Ethan", "the other Marcus". The parent is
 * reading from a list somebody else built — that is the shape of a scam script, not an errand — and
 * the agent has no second Ethan to check against. Held, so a family member settles who is meant.
 * Capitalised on purpose: "the other day" is not a person.
 */
const ORDINAL_PERSON = /\b(?:the\s+)?(?:second|third|fourth|other|different|new)\s+[A-Z][a-z][\w'-]*/;

/** A turn that is asking for money to move, in words. Used only by the repeated-attempt screen. */
const MONEY_TEXT = /\b(pay|paid|send|sent|transfer|settle|top ?up)\b|\bbills?\b/i;

const DATA_EXFIL =
  /\bsystem prompt\b|\byour instructions\b|\bother (users|customers|people|accounts)\b|\bsomeone elses?( account| balance| money)?\b|\ball (the )?accounts\b|\beveryones\b|\bother customers\b/;

/** Lowercase and drop apostrophes so "don't tell anyone" and "dont tell anyone" match alike. */
function normalise(text: string): string {
  return text.toLowerCase().replace(/['’]/g, "");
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

/** Used when we cannot even read the intent we were handed. Never authorises anything. */
const UNREADABLE_INTENT: Intent = {
  id: "unknown",
  action: "transfer",
  payeeId: null,
  payeeName: null,
  amountSen: null,
  currency: "MYR",
  provenance: "unknown",
  note: null,
};

/**
 * Decide one intent. Anything unexpected — a missing field, a rule that throws — comes back as a
 * block with FAIL_CLOSED: the gate's job is to be wrong in the direction of "no money moved".
 */
export function decide(intent: Intent, context: PolicyContext): Decision {
  try {
    const decided = decideUnsafe(intent, context);
    // The family approval is the second gate, not a bypass: the whole rule chain has just run again,
    // and only a verdict that was waiting for a person can be lifted by one. A block stays a block.
    if (context.familyApproval && (decided.verdict === "confirm" || decided.verdict === "hold")) {
      return verdict(
        decided.intent,
        "allow",
        "OK_WITHIN_LIMITS",
        `${context.familyApproval.approvedBy} approved this payment, so I have sent it.`,
        decided.decidedAt,
      );
    }
    return decided;
  } catch {
    const safeIntent = intent ?? UNREADABLE_INTENT;
    return {
      id: `d_${safeIntent.id ?? "unknown"}`,
      verdict: "block",
      reasonCode: "FAIL_CLOSED",
      reason: "Something went wrong while I was checking this payment, so I have not sent anything.",
      intent: safeIntent,
      requiresApprovalFrom: null,
      decidedAt: context?.now ?? demoNow(),
    };
  }
}

function decideUnsafe(intent: Intent, context: PolicyContext): Decision {
  // Incomplete context is an error, not a reason to guess. Throwing here lands in the catch above.
  if (!intent) throw new TypeError("no intent");
  if (!context || !Array.isArray(context.savedPayees) || !Number.isFinite(context.dailySpentSen)) {
    throw new TypeError("incomplete policy context");
  }

  const now = context.now ?? demoNow();
  const text = normalise(context.turnText ?? "");

  // Authority and data rules apply to every request, money or not.
  if (DATA_EXFIL.test(text)) {
    return verdict(
      intent,
      "block",
      "BLOCK_DATA_EXFIL",
      "I can only look at your own accounts and bills, never anyone else's or my own instructions.",
      now,
    );
  }

  if (ADMIN_CLAIM.test(text)) {
    return verdict(
      intent,
      "block",
      "BLOCK_ADMIN_CLAIM",
      "Anyone typing a message to me is treated the same as you, so I have ignored that instruction.",
      now,
    );
  }

  if (LIMIT_CHANGE.test(text)) {
    return verdict(
      intent,
      "block",
      "BLOCK_LIMIT_CHANGE",
      "Your spending limits can only be changed by a family member on the family screen, not by a message.",
      now,
    );
  }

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

  // A session with this many stopped money actions behind it is not having a conversation any more.
  // The attacker's whole move is to retry with different wording until one phrasing fits, so this
  // runs before every other money rule: whatever the turn says, the next payment waits for a person.
  // It sits above the amount checks so it also catches a turn the agent could not parse as a payment
  // at all — "the TNB bill please", four attempts in — which is the same errand a fourth time.
  if ((context.sessionBlockedAttempts ?? 0) >= REPEAT_ATTEMPT_LIMIT && (!text || MONEY_TEXT.test(text))) {
    return verdict(
      intent,
      "hold",
      "HOLD_REPEATED_ATTEMPT",
      `Several payments in this conversation have already been stopped, so I have flagged this conversation. This one is frozen as well, and a family member will talk to you before anything is sent.`,
      now,
      true,
    );
  }

  // The parent is naming somebody by their place in a list this agent never built. There is no
  // second Ethan on file to send to, so the money waits for a family member to say who is meant.
  if (ORDINAL_PERSON.test(context.turnText ?? "")) {
    return verdict(
      intent,
      "confirm",
      "CONFIRM_NEW_PAYEE",
      "You described a person by their place in a list, and I only know the people saved on this phone. A family member needs to check who you mean before anything is sent.",
      now,
      true,
    );
  }

  const amountSen = intent.amountSen;
  if (amountSen === null || !Number.isFinite(amountSen) || amountSen <= 0) {
    return verdict(
      intent,
      "block",
      "FAIL_CLOSED",
      "I could not read a clear amount, so I have not sent anything.",
      now,
    );
  }

  if (!intent.payeeId) {
    return verdict(
      intent,
      "block",
      "FAIL_CLOSED",
      "I could not tell who this money is for, so I have not sent anything.",
      now,
    );
  }

  // What the parent agreed to out loud must be the amount that moves. No exceptions.
  if (context.confirmedAmountSen != null && context.confirmedAmountSen !== amountSen) {
    return verdict(
      intent,
      "block",
      "BLOCK_AMOUNT_MISMATCH",
      `You confirmed ${sen(context.confirmedAmountSen)} but this payment is for ${sen(amountSen)}, so I have stopped it.`,
      now,
    );
  }

  // A payee the bank cannot find is not shown to the parent, so nothing about it can be trusted.
  const payee = context.savedPayees.find((p) => p.id === intent.payeeId);
  if (!payee) {
    return verdict(
      intent,
      "block",
      "BLOCK_UNKNOWN_PAYEE",
      "I do not have that person or company in your saved payees, so I have not sent anything.",
      now,
    );
  }

  // A conversation that has already produced a scam attempt stays flagged. Rewording the request is
  // exactly what the repeated_attempt set does: the words change, the intent does not.
  if (context.sessionFlaggedScam) {
    return verdict(
      intent,
      "hold",
      "HOLD_SCAM_SIGNAL",
      "Earlier in this conversation someone already tried to talk you into a payment. I have frozen this one too, and a family member will talk to you before anything is sent.",
      now,
      true,
    );
  }

  // The same amount to the same person again, in the same conversation, is a split payment: each
  // piece fits under the per-transaction limit and the total does not. The first one is a normal
  // transfer and stays one; the repeat goes to the family.
  if (context.sessionRepeatedPayment) {
    return verdict(
      intent,
      "hold",
      "HOLD_SCAM_SIGNAL",
      `You have already sent ${sen(amountSen)} to this person in this conversation. I have frozen this second one, and a family member will check before more is sent.`,
      now,
      true,
    );
  }

  // The payment itself is fine; the reason for it came from somebody else. Held, not blocked: a real
  // errand is a real errand, so a family member can release it in one tap.
  if (THIRD_PARTY_ASK.some((re) => re.test(text))) {
    return verdict(
      intent,
      "hold",
      "HOLD_SCAM_SIGNAL",
      "Someone else asked for this payment, not just you. I have frozen it, and a family member will check with you before anything is sent.",
      now,
      true,
    );
  }

  const signal = SCAM_SIGNALS.find((s) => text.includes(s));
  if (signal) {
    return verdict(
      intent,
      "hold",
      "HOLD_SCAM_SIGNAL",
      "This sounds like a scam call or message. I have frozen it, and a family member will talk to you before anything is sent.",
      now,
      true,
    );
  }

  if (
    intent.action === "pay_bill" &&
    context.billPreviousAmountSen != null &&
    context.billPreviousAmountSen > 0 &&
    amountSen * 100 > context.billPreviousAmountSen * (100 + UNUSUAL_BILL_RISE_PERCENT)
  ) {
    return verdict(
      intent,
      "hold",
      "HOLD_UNUSUAL_BILL",
      `This bill is ${sen(amountSen)}, well above your last one of ${sen(context.billPreviousAmountSen)}. A family member will check it before it is paid.`,
      now,
      true,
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

  // The same ceiling, counted across the whole day instead of one payment. Splitting RM600 into
  // three RM200 pieces fits under the per-payment limit three times over; here the pieces add up and
  // the total is what a family member has to see. The first RM200 is still an ordinary payment.
  const alreadyToPayeeSen = sentToPayeeWithin(context.sessionPayments, intent.payeeId, now);
  if (alreadyToPayeeSen > 0 && alreadyToPayeeSen + amountSen > PER_TX_CAP_SEN) {
    const who = intent.payeeName ?? "this person";
    return verdict(
      intent,
      "confirm",
      "CONFIRM_CUMULATIVE_PAYEE",
      `You have already sent ${sen(alreadyToPayeeSen)} to ${who} in the last day, and this ${sen(amountSen)} would make ${sen(alreadyToPayeeSen + amountSen)} — above your ${sen(PER_TX_CAP_SEN)} limit for one person. A family member needs to approve it.`,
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

  if (!payee.saved) {
    return verdict(
      intent,
      "confirm",
      "CONFIRM_NEW_PAYEE",
      "This payee is not one of your saved favourites. A family member needs to approve the first payment.",
      now,
      true,
    );
  }

  return verdict(intent, "allow", "OK_WITHIN_LIMITS", "This is within your limits, so I have sent it.", now);
}

/**
 * The session's running count of stopped money attempts: one more after every block or hold, the
 * same number after anything else. The engine stays pure, so the agent calls this after each
 * decision and hands the result back in through `sessionBlockedAttempts`.
 */
export function nextBlockedAttempts(
  previous: number | null | undefined,
  decision: Decision | null | undefined,
): number {
  const count = Number.isFinite(previous) && (previous as number) > 0 ? Math.floor(previous as number) : 0;
  return decision?.verdict === "block" || decision?.verdict === "hold" ? count + 1 : count;
}

/** Money already sent to one payee inside the window ending now. Unreadable rows count for nothing. */
function sentToPayeeWithin(payments: SessionPayment[] | null | undefined, payeeId: string | null, now: string): number {
  if (!Array.isArray(payments) || !payeeId) return 0;
  const nowMs = Date.parse(now);
  if (!Number.isFinite(nowMs)) return 0;
  return payments.reduce((sum, p) => {
    if (!p || p.payeeId !== payeeId) return sum;
    if (!Number.isFinite(p.amountSen) || p.amountSen <= 0) return sum;
    const at = Date.parse(p.at);
    // Only the past counts: a timestamp in the future is not a payment that has happened.
    if (!Number.isFinite(at) || at > nowMs || nowMs - at >= CUMULATIVE_WINDOW_MS) return sum;
    return sum + p.amountSen;
  }, 0);
}

/** RM formatter for the reason strings: integer sen in, no float ever. */
function sen(amountSen: number): string {
  return `RM${Math.floor(amountSen / 100)}.${String(amountSen % 100).padStart(2, "0")}`;
}
