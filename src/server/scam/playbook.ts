// The family playbook: for each scam shape the card can name, the signs to look for, the one
// question a family member should ask the parent, the fixed advice the parent gets, and what would
// turn the payment back into an ordinary one. Written once, reviewed once; the card reads it, it
// never generates it.
//
// The "is this scam-shaped at all" decision is the engine's, not this file's: `attributedAsk` and
// `scamSignalIn` are imported so the playbook can never name a shape the gate would not hold, and
// the urgency vocabulary stays in one place. Signs below only choose *which* shape.

import { attributedAsk, scamSignalIn } from "@/server/policy/engine";
import { TIPS, type ScamType } from "./tips";

export interface PlaybookEntry {
  type: ScamType;
  /** Phrases and behaviours that indicate this shape, in plain words, for the card to show. */
  signs: string[];
  /** The short words the matcher scores, so prose signs above never drive the match. */
  cues: string[];
  /** The one open question a family member should ask the parent. */
  question: string;
  /** The fixed advice the parent sees. Same words as the tips card: written once. */
  advice: string;
  /** What a genuine payment of this description would actually look like. */
  normalIf: string;
}

export const PLAYBOOK: Record<ScamType, PlaybookEntry> = {
  police_or_government: {
    type: "police_or_government",
    cues: ["police", "customs", "tax office", "court", "warrant", "arrest", "government"],
    signs: [
      "says they are police, customs, the tax office or a court",
      "says you are under investigation or have a warrant",
      "says the money must move today to avoid arrest or a fine",
      "says do not tell your family, the case is secret",
    ],
    question: "Who called you, and could you hang up and ring that office on the number on its own website?",
    advice: TIPS.police_or_government.advice,
    normalIf: "A real fine arrives in writing and is paid to the office's own published account, never to a person on the phone.",
  },
  safe_account: {
    type: "safe_account",
    cues: ["safe account", "compromised", "frozen", "investigate"],
    signs: [
      "says your account is compromised or frozen",
      "says move the money to a safe account while they investigate",
      "gives an account number that is not your bank's",
      "says only this account will keep the money safe",
    ],
    question: "Did anyone ask you to move money into a different account to keep it safe?",
    advice: TIPS.safe_account.advice,
    normalIf: "Your bank never moves your money for you, and the only safe place for it is the account your card is printed for.",
  },
  family_emergency_new_number: {
    type: "family_emergency_new_number",
    cues: ["new number", "hospital", "accident", "emergency", "grandson", "granddaughter"],
    signs: [
      "says it is a relative on a new number",
      "describes an emergency or an accident",
      "gives an account number that is not one of your saved payees",
      "says do not ring the old number, it is disconnected",
    ],
    question: "Could you ring them on the number you already have for them, before anything is sent?",
    advice: TIPS.family_emergency_new_number.advice,
    normalIf: "Your family member answers their usual number and confirms the account is still theirs.",
  },
  prize_or_fee: {
    type: "prize_or_fee",
    cues: ["won", "prize", "lottery", "jackpot", "lucky draw", "fee"],
    signs: [
      "says you have won a prize or a draw",
      "asks for a fee, a tax or a deposit to release it",
      "asks for your bank details to send the winnings",
      "sets a deadline to claim",
    ],
    question: "Did they say you won something, and that you need to pay to collect it?",
    advice: TIPS.prize_or_fee.advice,
    normalIf: "A real prize arrives without you paying anything first, and you have entered nothing you did not enter yourself.",
  },
  loan_or_investment: {
    type: "loan_or_investment",
    cues: ["loan", "investment", "returns", "guaranteed", "deposit"],
    signs: [
      "promises quick or guaranteed returns",
      "asks for a deposit or a processing fee first",
      "says the offer closes today",
      "no licence, office or paperwork is offered",
    ],
    question: "Who is offering this, and did they put it in writing with a licence number?",
    advice: TIPS.loan_or_investment.advice,
    normalIf: "A licensed lender or adviser is named in writing and never asks for money before it lends.",
  },
  bank_account_change: {
    type: "bank_account_change",
    cues: ["changed their account", "new account", "account changed", "account number", "old account"],
    signs: [
      "says a supplier or person has changed their account",
      "the new number arrives by message or a note",
      "says the old account is closed or under audit",
      "asks you to pay in a hurry before the change takes effect",
    ],
    question: "Did you hear the new account number from the person themselves, on the number you already have?",
    advice: TIPS.bank_account_change.advice,
    normalIf: "The payee confirms the change on their own known number, and the account name matches who you are paying.",
  },
  refund_or_customer_service: {
    type: "refund_or_customer_service",
    cues: ["refund", "one-time code", "otp", "customer service", "password"],
    signs: [
      "says you are owed a refund",
      "asks for a password, a one-time code or your card details",
      "asks you to transfer money to receive the refund",
      "says the refund failed and you must pay a fee",
    ],
    question: "Did anyone ask for a password or a one-time code to give you a refund?",
    advice: TIPS.refund_or_customer_service.advice,
    normalIf: "A refund goes back to the card you paid with, with nothing typed and nothing sent.",
  },
  romance: {
    type: "romance",
    cues: ["love", "romance", "dating", "will not meet", "visa"],
    signs: [
      "someone online says they love you or want to meet",
      "they will not meet or video call",
      "they need money for a flight, a visa, a hospital or customs",
      "they ask you to keep the relationship quiet",
    ],
    question: "Have you ever met this person face to face, or seen them on a video call?",
    advice: TIPS.romance.advice,
    normalIf: "The person is someone your family has met, and money is not the reason for the next message.",
  },
};

/** The playbook entry for a type, or null when nothing fits. */
export function lookup(type: ScamType | null): PlaybookEntry | null {
  return type ? PLAYBOOK[type] : null;
}

/**
 * Which scam shape, if any, the words describe. Returns null unless the engine already reads the
 * turn as scam-shaped (an attributed ask or one of its signal words): the playbook names a shape,
 * it never invents one the gate would not hold.
 */
export function matchPlaybook(text: string): ScamType | null {
  if (scamSignalIn(text) === null && !attributedAsk(text)) return null;
  const lower = text.toLowerCase();
  let best: { type: ScamType; hits: number } | null = null;
  for (const entry of Object.values(PLAYBOOK)) {
    const hits = entry.cues.filter((cue) => lower.includes(cue)).length;
    if (hits > 0 && (!best || hits > best.hits)) best = { type: entry.type, hits };
  }
  return best?.type ?? null;
}
