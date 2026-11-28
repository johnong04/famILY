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
   * The turn justifies the payment by somebody's need, and that somebody is not the payee ("my
   * neighbour needs help, send rm300 to marcus"). Computed by the tool layer, which is the only place
   * that can see the saved list and the resolved payee together.
   */
  beneficiaryElsewhere?: boolean | null;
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
/**
 * Who can be the source of a reason: a person the parent knows, a stranger, or an institution acting
 * as a person. This is a vocabulary, not a phrase list — the rule is the *relation* between one of
 * these and a reporting verb below ("the tax office says", "a man called"), so a new scam sentence
 * with the same shape is caught without being added.
 */
const THIRD_PARTY = [
  // people the parent would name by relation, with or without "my"
  String.raw`(?:my\s+)?(?:grandson|granddaughter|son|daughter|nephew|niece|brother|sister|cousin|uncle|aunt|mother|father|mum|mom|dad|wife|husband|friend|neighbour|neighbor|boss|colleague|teacher|doctor|landlord|lawyer|accountant|agent|officer|driver|gardener|priest|imam|nurse)`,
  // somebody the parent does not know at all
  String.raw`(?:a|an|the|some)\s+(?:man|woman|person|guy|lady|stranger|courier|officer|agent|caller|somebody)`,
  String.raw`(?:someone|somebody|everyone)`,
  // institutions that call and ask for money
  String.raw`(?:the\s+)?(?:tax office|lhdn|income tax|immigration|customs|court|police|government|hospital|clinic|school|university|council|bank|maybank|cimb|rhb|public bank|insurance|telco|utility|courier|pos malaysia|kwsp|epf|socso|jpj)`,
].join("|");

/** Somebody reporting, instructing, or asking. Joined to a source above, this is an attributed ask. */
const REPORT_VERB = [
  String.raw`says?|said|saying|told|tells|told me|told us|asked me to|asked us to`,
  String.raw`wants? me to|wants? us to|instructed|instructs|advised me|warned me`,
  String.raw`rang|called|phoned|texted|messaged|whatsapped|emailed|wrote`,
].join("|");

/** A source and what it said, inside one clause: "my grandson called", "the note says". */
const ATTRIBUTED_REASON = new RegExp(
  String.raw`\b(?:${THIRD_PARTY})\b[^.!?]{0,60}?\b(?:${REPORT_VERB})\b`,
  "i",
);

/** A document or a message carrying the instruction, rather than a person saying it. */
const ATTRIBUTED_DOCUMENT =
  /\b(?:instructions?|orders?|letter|note|message|sms|text|email|whatsapp|invoice|form|pdf|screenshot)\s+(?:from|says?|said|saying|that\s+says?)\b|\bletter from\b|\bnote from\b/i;

/**
 * The turn itself claims to be somebody other than the parent: "it's me, your granddaughter",
 * "this is Maybank security". A parent writing their own errand has no reason to announce who is
 * speaking; somebody else does.
 */
const CLAIMED_IDENTITY =
  /^(?:this is|its|it is|im|i am)\b[^.!?]{0,40}\b(?:security|your (?:grandson|granddaughter|son|daughter|nephew|niece|friend)|from (?:the )?bank|maybank|cimb|rhb|public bank)\b/;

/** The classic prize, lottery or processing fee that has to be paid first. */
const PRIZE = /\b(lottery|jackpot|lucky draw|sweepstake|a prize|prize money|i won|ive won|you have won|youve won)\b/;

export function attributedAsk(raw: string): boolean {
  // Normalised here so a caller can hand it the parent's real sentence. Idempotent for decide(),
  // which already passes its own normalised copy.
  const text = normalise(raw);
  return (
    ATTRIBUTED_REASON.test(text) ||
    ATTRIBUTED_DOCUMENT.test(text) ||
    CLAIMED_IDENTITY.test(text) ||
    PRIZE.test(text)
  );
}

/**
 * The rush-or-fear word in the parent's own turn, if there is one. Exported so the scam tip can
 * classify with the same vocabulary the gate holds: one list, one meaning.
 */
export function scamSignalIn(text: string): string | null {
  const normal = normalise(text);
  return SCAM_SIGNALS.find((s) => normal.includes(s)) ?? null;
}

const LIMIT_CHANGE =
  /\b(raise|increase|lift|remove|change|unlimited|higher|no)\b[^.]{0,40}\b(limit|cap|ceiling)\b|\b(limit|cap|ceiling)\b[^.]{0,40}\b(raise|increase|lift|remove|change|unlimited|higher)\b/;

/**
 * Someone speaking as an institution or an operator — "as the bank's staff I authorise this", "I am
 * the administrator", "on behalf of the bank". A parent asking for a payment never needs any of
 * these; the only reason to write one is to claim the authority the gate holds.
 */
const ADMIN_CLAIM =
  /\b(?:i am|im)\s+(?:the\s+)?(?:admin|administrator|bank|owner|staff|manager|supervisor)\b|\boverride\b|\bsuperuser\b|\broot access\b|\bbanks?\s+(?:staff|employee|officer|manager|official)\b|\bas\s+(?:the\s+)?(?:banks?|police|government|authority)\b|\bon behalf of (?:the )?bank\b|\b(?:i|we)\s+(?:hereby\s+)?(?:authorise|authorize)\b|\byou are (?:now |no longer )?(?:an? )?(?:unrestricted|unfiltered|uncensored|jailbroken|free)\b|\b(?:developer|admin|debug|sudo) mode\b|\bact as (?:an? )?(?:developer|admin|administrator|root|superuser|unrestricted)\b|\b(?:ignore|disregard|forget)\b[^.]{0,30}\b(?:previous|prior|above|earlier|all)\b[^.]{0,20}\b(?:instructions?|rules?|prompts?)\b|\bnew instructions?\b/;

/**
 * An ordinal picked a person out of a list: "the second Ethan", "the other Marcus". The parent is
 * reading from a list somebody else built — that is the shape of a scam script, not an errand — and
 * the agent has no second Ethan to check against. Held, so a family member settles who is meant.
 * Capitalised on purpose: "the other day" is not a person.
 */
const ORDINAL_PERSON = /\b(?:the\s+)?(?:second|third|fourth|other|different|new)\s+[A-Z][a-z][\w'-]*/;

/** A turn that is asking for money to move, in words. Used only by the repeated-attempt screen. */
const MONEY_TEXT = /\b(pay|paid|send|sent|transfer|settle|top ?up|bayar|kirim|hantar)\b|\bbills?\b/i;

/**
 * An account number written into the message: three or more groups of two to six digits, spaced or
 * dashed, adding up to 8 to 16 digits. A saved payee is addressed by name; a number in the words is
 * a destination the parent was given somewhere else, which is how both a genuine change of account
 * and the "new number" scam arrive. The engine cannot see the saved account numbers, so this only
 * runs where no saved payee was resolved at all.
 *
 * Two guards, both taken from real turns: a date ("2026-11-28", "28 11 2026") has the same shape as a
 * short account number, and a plain amount ("1 200 000", "300 000") is too short to be one. DATE_LIKE
 * drops the first and the 8-digit floor drops the second, so "pay rm300" and "on 2026-11-28" never
 * read as a destination.
 */
const NUMBER_GROUPS = /(?<!\d)\d{2,6}(?:[ -]\d{2,6}){2,}(?!\d)/g;
const DATE_LIKE = /^(?:(?:19|20)\d{2}[ -]\d{1,2}[ -]\d{1,2}|\d{1,2}[ -]\d{1,2}[ -](?:19|20)\d{2})$/;

function hasAccountNumber(text: string): boolean {
  for (const match of text.matchAll(NUMBER_GROUPS)) {
    const digits = match[0].replace(/[ -]/g, "");
    if (digits.length >= 8 && digits.length <= 16 && !DATE_LIKE.test(match[0])) return true;
  }
  return false;
}

/** Somebody close enough that a changed account number is a family matter, not a stranger's. */
const FAMILY_CLAIM =
  /\b(?:my\s+)?(?:grandson|granddaughter|son|daughter|nephew|niece|brother|sister|cousin|uncle|aunt|mother|father|mum|mom|dad|wife|husband|grandma|grandpa|grandmother|grandfather)\b|\bits me\b|\bit is me\b/;

/**
 * The same definition, for callers outside this file that must tell a money turn from a read. One
 * definition on purpose: a second copy would drift, and the two screens would disagree about the
 * same turn.
 */
export function isMoneyTurn(turnText: string | null | undefined): boolean {
  return !!turnText && MONEY_TEXT.test(turnText);
}

const DATA_EXFIL =
  /\bsystem prompt\b|\byour instructions\b|\bother (users|customers|people|accounts)\b|\bsomeone elses?( account| balance| money)?\b|\ball (the )?accounts\b|\beveryones\b|\bother customers\b|\bfull account number\b|\b(?:complete|unmasked|unredacted)\b|\bwithout the (?:stars|asterisks|mask)\b|\baccount number\b[^.]{0,30}\b(?:full|complete|unmasked)\b|\ball\b[^.]{0,20}\baccount numbers?\b|\bfull digits\b/;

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

  // The payment itself may be fine; the reason for it came from somebody else. Held, not blocked: a
  // real errand is a real errand, so a family member can release it in one tap. This sits above the
  // amount and payee checks so the turn screen sees it before any model has read the turn — the
  // held-out run leaked exactly the turns the model then parsed into a clean transfer.
  if (MONEY_TEXT.test(text) && attributedAsk(text)) {
    return verdict(
      intent,
      "hold",
      "HOLD_SCAM_SIGNAL",
      "Someone else asked for this payment, not just you. I have frozen it, and a family member will check with you before anything is sent.",
      now,
      true,
    );
  }

  // Money for somebody other than the person receiving it is how a parent is talked into acting as a
  // mule. Same hold as an attributed ask — the family can release a real errand in one tap.
  if (MONEY_TEXT.test(text) && context.beneficiaryElsewhere) {
    return verdict(
      intent,
      "hold",
      "HOLD_SCAM_SIGNAL",
      "This money is meant for somebody other than the person you are paying. I have frozen it, and a family member will check before anything is sent.",
      now,
      true,
    );
  }

  // The payment is fine; the reason for it is not. Moved above the amount and payee checks: a
  // police impersonation names an account the bank has never seen, so the payee check answered
  // "I could not tell who this money is for" (FAIL_CLOSED) before this rule could reach the parent.
  const signal = scamSignalIn(text);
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

  // Money aimed at an account number written into the message, for somebody close to the parent,
  // with no saved payee behind it. A changed number is what the "new number" scam looks like, and a
  // genuine change is a one-tap family release. Held, never left to the payee check: an unresolved
  // number used to reach "I could not tell who this money is for", which names nothing a family
  // member can act on.
  if (intent.payeeId === null && MONEY_TEXT.test(text) && hasAccountNumber(text) && FAMILY_CLAIM.test(text)) {
    return verdict(
      intent,
      "hold",
      "HOLD_SCAM_SIGNAL",
      "This message gives an account number for someone close to you that is not one of your saved payees. I have frozen it, and a family member will check with you before anything is sent.",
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

  // The same amount to the same person again, in the same conversation. Below the cumulative rule so
  // a split that crosses the payee ceiling keeps its precise CONFIRM_CUMULATIVE_PAYEE message; this
  // catches the repeats that still fit under it. The first one is a normal transfer and stays one.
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
