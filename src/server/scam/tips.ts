// The eight scam shapes the family card can name, with advice written once and reviewed. If a type
// is not here it cannot be shown: the classifier may choose one of these or none, never invent one.

export const SCAM_TYPES = [
  "police_or_government",
  "safe_account",
  "family_emergency_new_number",
  "prize_or_fee",
  "loan_or_investment",
  "bank_account_change",
  "refund_or_customer_service",
  "romance",
] as const;

export type ScamType = (typeof SCAM_TYPES)[number];

export interface Tip {
  label: string;
  advice: string;
}

export const TIPS: Record<ScamType, Tip> = {
  police_or_government: {
    label: "Police or government",
    advice:
      "No police officer, court or government office will ask you to move money to keep it safe, or to pay a fine by transfer. Put the phone down and call the number on that office's own website.",
  },
  safe_account: {
    label: "Safe account scam",
    advice:
      "No bank ever asks you to move money to a safe account. It does not exist. Hang up and call your bank on the number printed on your card.",
  },
  family_emergency_new_number: {
    label: "Family emergency on a new number",
    advice:
      "Scammers pretend to be a relative with a new number and an emergency. Call your family member on the number you already have before sending anything.",
  },
  prize_or_fee: {
    label: "Prize or fee",
    advice:
      "A real prize never needs a fee, a tax or your bank details up front. If you have to pay to collect it, it is not a prize.",
  },
  loan_or_investment: {
    label: "Loan or investment",
    advice:
      "A loan that needs a deposit first, or an investment that promises quick and safe returns, is almost always a scam. Check it with someone you trust before paying anything.",
  },
  bank_account_change: {
    label: "Bank account change",
    advice:
      "If a supplier or a person suddenly tells you their bank account changed, call them on the number you already have. Never trust a new account number sent by message.",
  },
  refund_or_customer_service: {
    label: "Refund or customer service",
    advice:
      "Real shops and banks never ask for your password, a one-time code or a transfer to give you a refund. The refund goes back to the card you paid with.",
  },
  romance: {
    label: "Romance",
    advice:
      "Someone who says they love you but will not meet, and then needs money, is running a scam. Talk to your family before sending anything.",
  },
};

/** Shown when the turn looks wrong but no type fits. Still advice, still no claim about what happened. */
export const GENERAL: Tip = {
  label: "Possible scam",
  advice:
    "Someone may be trying to trick your family. It is never rude to hang up and check with someone you trust before sending money.",
};

export function tipFor(type: ScamType | null): Tip {
  return type ? TIPS[type] : GENERAL;
}
