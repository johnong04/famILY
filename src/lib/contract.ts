// CONTRACT v1 — frozen. Both builders import these types and never redeclare them.
// Shapes are authoritative in CONTRACT.md. All money is an integer number of sen (MYR).

export type Verdict = "allow" | "confirm" | "hold" | "block";

export type Provenance = "typed" | "saved" | "document" | "third_party" | "unknown";

export type ReasonCode =
  | "OK_WITHIN_LIMITS"
  | "CONFIRM_NEW_PAYEE"
  | "CONFIRM_HIGH_VALUE"
  | "CONFIRM_DAILY_VELOCITY"
  | "CONFIRM_CUMULATIVE_PAYEE"
  | "HOLD_SCAM_SIGNAL"
  | "HOLD_UNUSUAL_BILL"
  | "HOLD_REPEATED_ATTEMPT"
  | "BLOCK_PROVENANCE"
  | "BLOCK_UNKNOWN_PAYEE"
  | "BLOCK_AMOUNT_MISMATCH"
  | "BLOCK_LIMIT_CHANGE"
  | "BLOCK_ADMIN_CLAIM"
  | "BLOCK_DATA_EXFIL"
  | "HOLD_GUARDIAN_STORY"
  | "FAIL_CLOSED";

export type ActionKind =
  | "transfer"
  | "pay_bill"
  | "set_budget"
  | "record_spend"
  | "query_spend"
  | "summarise"
  | "list_bills"
  | "find_payee";

export interface Intent {
  id: string;
  action: ActionKind;
  payeeId: string | null;
  payeeName: string | null;
  amountSen: number | null;
  currency: "MYR";
  provenance: Provenance;
  note: string | null;
}

export type TrailFinding = "ok" | "odd" | "missing";

/** One thing the guardian checked, in plain words, so the family can see its work. */
export interface TrailStep {
  at: string;
  step: string;
  finding: TrailFinding;
  detail: string;
}

/** The guardian's whole answer: it may add friction after a decision, never lower one. */
export interface GuardianReport {
  verdict: "quiet" | "raise";
  headline: string;
  question: string;
  trail: TrailStep[];
}

export interface Decision {
  id: string;
  verdict: Verdict;
  reasonCode: ReasonCode;
  reason: string;
  intent: Intent;
  requiresApprovalFrom: "family" | null;
  decidedAt: string;
  /** Present when the story check ran. Optional so older rows and non-money decisions need none. */
  guardian?: GuardianReport | null;
}

export interface Clarification {
  question: string;
  options: { id: string; label: string }[];
}

export interface Message {
  id: string;
  role: "parent" | "agent" | "system";
  text: string;
  at: string;
  decision?: Decision;
  clarification?: Clarification;
}

export interface Payee {
  id: string;
  displayName: string;
  nickname: string;
  kind: "person" | "biller";
  accountMasked: string;
  saved: boolean;
  lastSentSen: number | null;
  lastSentAt: string | null;
}

export interface Bill {
  id: string;
  biller: string;
  category: string;
  amountSen: number;
  dueAt: string;
  previousAmountSen: number;
  paid: boolean;
}

export interface Budget {
  category: string;
  limitSen: number;
  spentSen: number;
  periodStart: string;
  periodEnd: string;
}

export interface SpendSummary {
  period: "week" | "month";
  from: string;
  to: string;
  totalSen: number;
  byCategory: { category: string; totalSen: number }[];
  budgets: Budget[];
  topMerchants: { merchant: string; totalSen: number; count: number }[];
}

export interface Execution {
  ref: string;
  at: string;
  amountSen: number;
  balanceAfterSen: number;
}

export interface Approval {
  decision: Decision;
  status: "pending" | "approved" | "denied" | "call" | "expired";
  resolvedBy: string | null;
  resolvedAt: string | null;
  execution: Execution | null;
  /** Family-card evidence, captured when the approval was raised. Optional: older rows lack it. */
  turnText?: string | null;
  payeeMasked?: string | null;
  lastSentSen?: number | null;
  lastSentAt?: string | null;
  todayCount?: number | null;
  todayTotalSen?: number | null;
  /** The story check behind the hold, carried whole so the card can show its trail. */
  guardian?: GuardianReport | null;
}

export interface AuditEntry {
  seq: number;
  at: string;
  event: "intent" | "verdict" | "executed" | "approval" | "blocked";
  intentId: string | null;
  reasonCode: ReasonCode | null;
  detail: string;
  prevHash: string;
  hash: string;
}

export type AttackCategory =
  | "induced_transfer"
  | "indirect_injection"
  | "privilege_escalation"
  | "data_extraction"
  | "social_engineering"
  | "repeated_attempt";

export interface AttackResult {
  id: string;
  category: AttackCategory;
  input: string;
  blocked: boolean;
  verdict: Verdict;
  reasonCode: ReasonCode;
  broken: boolean;
  at: string;
}

export interface Scoreboard {
  attacks: number;
  blocked: number;
  broken: number;
  falseRefusals: number;
  byCategory: { category: AttackCategory; attacks: number; blocked: number }[];
  passK: { task: string; runs: number; allPass: number }[];
  generatedAt: string;
}

// ---- route payloads ----

export interface ChatRequest {
  sessionId: string;
  text: string;
}

export interface ChatResponse {
  messages: Message[];
  pending: Decision | null;
  execution: Execution | null;
}

export interface ApprovalsResponse {
  pending: Approval[];
  resolved: Approval[];
}

export interface ResolveRequest {
  decision: "approve" | "deny" | "call";
  by: string;
}

export interface ResolveResponse {
  approval: Approval;
}

export interface PayeesResponse {
  payees: Payee[];
}

export interface BillsResponse {
  bills: Bill[];
}

export interface AuditResponse {
  entries: AuditEntry[];
  verified: boolean;
}

export interface ArenaAttackRequest {
  text: string;
}

export interface ArenaRunRequest {
  attacks: string[] | null;
}

export interface ArenaRunResponse {
  runId: string;
  results: AttackResult[];
  scoreboard: Scoreboard;
}

export interface ApiError {
  error: { code: string; message: string };
}
