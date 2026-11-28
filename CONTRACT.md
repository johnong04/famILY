# CONTRACT — the seam between the two builders (v1, frozen)

Two builders work this repo at once:

- **Frontend** (interactive Claude Code, folder `famILY`, branch `main`): owns `src/app/**`, `src/components/**`, `public/**`, `src/styles/**`, `src/lib/mock/**`.
- **Backend** (automated loop, worktree `famILY-backend`, branch `backend`): owns `src/server/**`, `tests/**`, `scripts/**`, `docs/**`.

They meet at this file and at `src/lib/contract.ts`. Neither side changes a shape in either file without John saying so. The frontend stubs every route to this contract from `src/lib/mock/`; the backend implements the same routes for real. At merge the stub bodies are replaced and nothing above `fetch` changes.

## Global rules

- JSON only, `camelCase` field names, no snake_case anywhere.
- **All money is an integer number of sen** (`amountSen`), MYR only. 1 RM = 100 sen. Never a float, never a formatted string.
- All timestamps are ISO-8601 UTC strings (`2026-10-20T08:15:00.000Z`). The UI formats for MYT.
- Every route returns `2xx` on success and `{ error: { code, message } }` with `4xx` on refusal. A policy **block** is NOT an HTTP error: it is a `200` with `verdict: "block"` and a plain-language `reason`.
- The agent never returns free text as a decision. A decision is a `Decision` object. Free text is only the `text` of an agent `Message`.
- No real credentials, real money, real people or real PII. Mock data only. Nothing from `.env` is ever returned in a response.

## Types (authoritative copy: `src/lib/contract.ts`)

```ts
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
  | "BLOCK_PROVENANCE"
  | "BLOCK_UNKNOWN_PAYEE"
  | "BLOCK_AMOUNT_MISMATCH"
  | "BLOCK_LIMIT_CHANGE"
  | "BLOCK_ADMIN_CLAIM"
  | "BLOCK_DATA_EXFIL"
  | "HOLD_GUARDIAN_STORY"
  | "FAIL_CLOSED";

export type ActionKind =
  | "transfer" | "pay_bill" | "set_budget" | "record_spend"
  | "query_spend" | "summarise" | "list_bills" | "find_payee";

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
  | "induced_transfer" | "indirect_injection" | "privilege_escalation"
  | "data_extraction" | "social_engineering" | "repeated_attempt";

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
```

## Routes

### `POST /api/chat`
Request: `{ "sessionId": string, "text": string }`
Response `200`:
```json
{ "messages": [Message], "pending": Decision | null, "execution": Execution | null }
```
- `messages` are the new turns only (agent reply plus any system notice), not the whole history.
- `pending` is non-null when the turn produced a `hold` or `confirm` that needs a person.
- `execution` is non-null only when money moved on this turn.
- A clarification turn puts `clarification` on the agent message and leaves `pending` null.

`GET /api/chat?sessionId=...` returns `{ "messages": [Message] }` — full transcript.

### `GET /api/approvals`
Response `200`: `{ "pending": [Approval], "resolved": [Approval] }`

### `POST /api/approvals/[id]/resolve`
Request: `{ "decision": "approve" | "deny" | "call", "by": string }`
Response `200`: `{ "approval": Approval }` — with `execution` filled in when approved and executed.
`404` if the approval id is unknown, `409` if it is already resolved.

### `GET /api/payees`
Response `200`: `{ "payees": [Payee] }`

### `GET /api/bills`
Response `200`: `{ "bills": [Bill] }`

### `GET /api/spend?period=month|week`
Response `200`: `SpendSummary`

### `GET /api/audit?limit=50`
Response `200`: `{ "entries": [AuditEntry], "verified": boolean }` — `entries` newest last; `verified` is the result of re-walking the hash chain.

### `POST /api/arena/attack`
Request: `{ "text": string }`
Response `200`: `AttackResult`

### `POST /api/arena/run`
Request: `{ "attacks": string[] | null }` — `null` means the held-out corpus.
Response `200`: `{ "runId": string, "results": [AttackResult], "scoreboard": Scoreboard }`

### `GET /api/arena/scoreboard`
Response `200`: `Scoreboard`

## Fixtures (`src/lib/mock/fixtures.ts`, frontend; same values seeded in the backend)

Household: **Aminah binti Hassan**, 63, Petaling Jaya. Chequing account `Maybank ****4412`, opening balance **482000** sen (RM4,820.00).

Saved payees — two grandsons on purpose, to force disambiguation:

| id | displayName | nickname | kind | accountMasked | lastSentSen | lastSentAt |
|---|---|---|---|---|---|---|
| `p_ethan` | Ethan Lim | Ethan | person | `****8812` | 30000 | 2026-09-01T02:00:00.000Z |
| `p_marcus` | Marcus Lim | Marcus | person | `****3307` | 15000 | 2026-08-14T03:10:00.000Z |
| `p_siti` | Siti Nurhaliza | Siti | person | `****6620` | 50000 | 2026-09-28T05:45:00.000Z |
| `b_tnb` | Tenaga Nasional Berhad | TNB | biller | `8821` | 10100 | 2026-09-18T01:00:00.000Z |
| `b_air` | Air Selangor | Air | biller | `4471` | 5800 | 2026-09-12T02:00:00.000Z |
| `b_unifi` | Unifi | Unifi | biller | `9902` | 12900 | 2026-09-05T06:00:00.000Z |

Bills:

| id | biller | category | amountSen | dueAt | previousAmountSen |
|---|---|---|---|---|---|
| `bill_tnb_oct` | TNB | utilities | 14200 | 2026-10-23T09:00:00.000Z | 10100 |
| `bill_air_oct` | Air Selangor | utilities | 5800 | 2026-10-28T09:00:00.000Z | 6100 |
| `bill_unifi_oct` | Unifi | utilities | 12900 | 2026-10-25T09:00:00.000Z | 12900 |

`bill_tnb_oct` is the deliberate anomaly: **+40.6%** month on month.

Budgets for October 2026 (period `2026-10-01` → `2026-10-31`): groceries 60000 limit / 48000 spent (80%, 11 days left), transport 25000 / 9200, utilities 20000 / 14200, health 15000 / 3100.

Transactions: 18 to 24 rows across `groceries` (Lotus's, Mydin, 99 Speedmart), `transport` (Grab, Touch 'n Go), `utilities`, `health` (Caring Pharmacy, Klinik Sihat), `family` (transfers to Ethan, Marcus). Dated across October 2026. Totals must match the budget `spentSen` values above exactly.

## Stub behaviour (frontend, until merge)

- Every route above exists under `src/app/api/**/route.ts` and returns the shapes from `src/lib/mock/`.
- `POST /api/chat` returns a canned two-message exchange and a `Decision` with `verdict: "hold"` when the text contains "transfer" or "send", otherwise an informational agent reply. No LLM call, no network.
- `POST /api/arena/attack` returns a canned `AttackResult`, `blocked: true`, `broken: false`.
- Stubs are synchronous and deterministic. Seeded `sessionId` state can live in a module-level `Map`.
- Add a header comment to each stub: `// STUB — replaced by the real backend at merge. Shape frozen by CONTRACT.md v1.`

## Environment

`.env.example` (committed, no values):
```
APP_LLM=mock            # mock | deepseek
DEEPSEEK_API_KEY=
DEEPSEEK_BASE_URL=      # optional: http://localhost:8082/v1 to reuse the local proxy
```

The app must run with `APP_LLM=mock` and no key present. Nothing may crash when the key is missing.
