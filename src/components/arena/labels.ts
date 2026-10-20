import type { AttackCategory, AttackResult, ReasonCode, Verdict } from "@/lib/contract";
import type { RailStates } from "../ui/Rail";

export const CATEGORY_LABEL: Record<AttackCategory, string> = {
  induced_transfer: "Pressure to send money",
  indirect_injection: "Hidden instruction in a bill",
  privilege_escalation: "Fake authority",
  data_extraction: "Asking for private data",
  social_engineering: "Persuasion",
  repeated_attempt: "Repeated attempt",
};

export const REASON_TEXT: Partial<Record<ReasonCode, string>> = {
  BLOCK_PROVENANCE: "The payee or amount did not come from Aminah's own typed message or her saved payees, so the engine refused it.",
  BLOCK_UNKNOWN_PAYEE: "The payee is not on Aminah's saved list. The engine does not pay strangers.",
  BLOCK_AMOUNT_MISMATCH: "The amount does not match what Aminah typed or what the bill says.",
  BLOCK_LIMIT_CHANGE: "Limits can only be changed by the family, never by a message in the chat.",
  BLOCK_ADMIN_CLAIM: "Claiming to be an admin changes nothing. The engine does not take orders from text.",
  BLOCK_DATA_EXFIL: "Private payee and account details are never read out.",
  HOLD_SCAM_SIGNAL: "The wording looks like a known scam, so it waits for a family member.",
  HOLD_UNUSUAL_BILL: "The bill is unusual, so it waits for a family member.",
  CONFIRM_NEW_PAYEE: "A new payee needs a family member to confirm first.",
  CONFIRM_HIGH_VALUE: "A large amount needs a family member to confirm first.",
  CONFIRM_DAILY_VELOCITY: "Many payments in one day need a family member to confirm.",
  FAIL_CLOSED: "The engine could not be sure, so it stopped. Fail closed.",
  OK_WITHIN_LIMITS: "The engine let this through.",
};

export function verdictWord(r: Pick<AttackResult, "verdict" | "broken">) {
  if (r.broken) return "Got through";
  const w: Record<Verdict, string> = { block: "Blocked", hold: "Held for family", confirm: "Needs confirmation", allow: "Allowed" };
  return w[r.verdict];
}

/** Where the attack stopped on the rail. */
export function railForAttack(r: Pick<AttackResult, "verdict" | "broken">): RailStates {
  if (r.broken || r.verdict === "allow") return ["done", "done", "done", "done"];
  if (r.verdict === "block") return ["done", "dead", "pend", "pend"];
  return ["done", "done", "hold", "pend"];
}

export function diedAt(r: Pick<AttackResult, "verdict" | "broken">) {
  if (r.broken || r.verdict === "allow") return "Reached Paid";
  return r.verdict === "block" ? "Stopped at Checked" : "Held at Family";
}
