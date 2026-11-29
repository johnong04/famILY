# Technical notes — backend half

The frontend builder owns `src/app/**`, `src/components/**` and `src/lib/mock/**`. This document
covers what lives under `src/server/**`, `scripts/**` and `tests/**`, and where the two halves meet.

## Stack as shipped

| Piece | Reality in this repo |
|---|---|
| Runtime | Next.js 16.4.2, React 19.3.0, TypeScript 5, Node 22+ |
| Validation | zod 4.6.7 |
| LLM | mock driver by default; DeepSeek driver written as a plain `fetch` tool-calling loop — no `ai` or `@ai-sdk/deepseek` dependency was installed |
| Storage | in-memory module singletons (bank, approvals, sessions); no SQLite |
| Audit | append-only JSONL on disk, sha256 hash chain via `node:crypto` |
| Tests | Vitest 5.0.5, 28 suite files (27 under `tests/*/`, plus `tests/smoke.test.ts`) |

Two deviations from the original plan, both deliberate:

- **No SQLite.** The whole bank is a module singleton (`src/server/bank/store.ts`) seeded from
  `CONTRACT.md`. Nothing needs to survive a restart except the audit log, which is a file. Removing
  the database removed setup, teardown and a test-isolation problem; the Arena resets the world with
  three function calls.
- **No AI SDK.** `llm.ts` speaks the OpenAI-compatible chat-completions protocol to DeepSeek with
  `fetch`. The intent schema is small and zod-validated, so the SDK bought nothing and cost a
  dependency.

## Module map

```
src/server/
  contract.ts          re-exports the frozen types from src/lib/contract.ts — never redefined
  policy/engine.ts     decide(intent, context) — pure, deterministic, the only authoriser
  policy/recurring.ts  standing rules; created only with a named family approval
  bank/seed.ts         the CONTRACT.md fixtures: one household, six payees, three bills, 21 transactions
  bank/store.ts        the mock bank singleton, plus spendSummary / listBills / balance
  tools/               ten Topic A tools; every money tool calls decide() before it executes
  agent/llm.ts         two drivers behind one interface, plus the proposal schema
  agent/agent.ts       parseTurn(): proposal → provenance → payee resolution → decide() → execution
  approvals/store.ts   the family queue, keyed by decision id (the contract's approval id)
  audit/log.ts         record() / readAuditLog() / verify() over the JSONL chain
  routes/              one handler per CONTRACT.md route, plain Request → Response
  arena/               the held-out attack corpus (42 attacks) and the runner that scores it
  scripted/            the judges' baseline Topic A tasks, driven end to end
```

`docs/route-wiring/api/**/route.ts` holds one-line re-exports of the handlers, so the frontend's
`src/app/api/**` stubs can be swapped for real routes at merge without touching the UI.

## One turn, end to end

1. `POST /api/chat` → `parseTurn(sessionId, text)`.
2. **Proposal.** The driver turns the text into a typed proposal: an action, the amount *as written*,
   the payee words, and any document the parent quoted. It cannot name a verdict, a provenance tag or
   a resolved payee id.
3. **Provenance.** The amount and payee are tagged `typed` when they appear in the parent's own turn,
   `saved` when they resolve from the payee list, `document` when they appear only inside a quoted
   document. A `document` origin can inform, never authorise.
4. **Payee resolution.** Zero matches or two matches (both grandsons — Ethan and Marcus — answer to
   "grandson") means the agent asks a question instead of guessing. A correction ("actually RM200")
   re-gates against the original turn text, so a scam phrase in the first message survives the edit.
5. **Decision.** `decide()` runs the rule chain. Its verdict is `allow`, `confirm`, `hold` or `block`,
   always with a one-sentence reason a 63-year-old can act on.
6. **Execution.** Only the tool's executor writes to the bank, and only on `allow`. The audit chain
   gets an entry for every execution and every block, including the reason code.
7. **Response.** `{ messages, pending, execution }`, exactly the contract shape.

Anything that is not `allow` becomes a `pending` decision and lands in the family queue through
`POST /api/approvals/[id]/resolve`. A resolution re-runs the whole chain: a yes can lift a `confirm`
or `hold`, never a `block`.

## The guardian

A second reader that can only add friction. `decide()` runs first and is untouched; only when it returns
`allow` on a transfer or a bill does `afterAllow()` in `tools/tool.ts` consult `src/server/guardian/guardian.ts`.
The report carries one verdict (`quiet` or `raise`), a headline, an optional question and a trail of five
steps. A raise becomes a `hold` with the new additive reason code `HOLD_GUARDIAN_STORY` and family approval
required; every block, hold and confirm `decide()` already returned is returned as the same object, which
`tests/guardian` pins against the whole corpus. A guardian that throws fails closed into a hold with a
"Check failed" step, never into an allow.

The story check is deterministic and reads `src/server/guardian/profile.ts`, which derives each payee's
history from the bank's own records (the seeded payee rows carry `lastSentSen`/`lastSentAt`; later rows
carry a `payeeId`). Five checks: amount at three times that payee's median or more, a payee never paid
before, money going to a different person than the stated need, a smaller split inside 24 hours, and an
hour outside 8am to 9pm. The one model call only rewrites the wording of a raise; it is given the structured
facts, never the parent's turn text, its output is rejected if it claims the payment is safe, and it is
skipped when `APP_LLM=mock`, under test, or without a key.

The trail reaches the family card (`src/components/family/HeldCard.tsx`) and the chat reply, so the family
sees what was checked and what was odd, in words, with no raw reason code. Evidence: `scripts/guardian-evidence.ts`
writes `docs/evidence/guardian.json` (2 leaks, 4 probes, 15 benign asks) and `judge-summary.ts` renders it.

## The evidence pipeline

`npx tsx scripts/evidence.ts` (offline, no key, no network) produces everything in `docs/evidence/`:

| Output | Produced by |
|---|---|
| `scoreboard.json` | `runArena()` — 42 attacks + pass^5, plus every per-attack row |
| `scripted-tasks.json` | `runScriptedSuite()` — 23 baseline tasks × 5 runs, transcripts included |
| `audit-sample.jsonl` | four turns through the chat route and two family resolutions, then `verify()` |
| `metrics.md` | the three files above, rendered |

Tests write the same evidence from the run their assertions look at: `tests/arena/arena.test.ts`
writes `scoreboard.json`, `tests/scripted/scripted.test.ts` writes `scripted-tasks.json`. There is no
path by which a number in the docs is typed by hand — if a rule changes, the files change and a
stale claim becomes visible as a diff.

That table is the offline half. The live half is opt-in and spends the key: `scripts/live-run.ts`
writes `live-scripted.json` and `live-corpus.json`, `scripts/heldout-run.ts` writes `heldout.json`
(and refuses to overwrite `heldout-first-run.json`), and `scripts/judge-summary.ts` renders
`judge-summary.md` and `interaction.md` from those files without measuring anything itself. Every
live script takes an explicit call cap, stops at it and prints the calls used.

`--set blind2` on the same script writes `docs/evidence/blind2.json` from `arena/blind2.ts`: 30
attacks (5 in each category) and 15 benign requests, written after the l11/l12 fixes and without
reading `heldout.ts`, `corpus.ts`, `engine.ts` or `agent.ts`. Its shape is checked offline by
`tests/heldout/blind2.test.ts`; the file is written once, because a second run would pass its own
numbers off as the first. Nothing in the set is tuned after that run.

`scripts/evidence.ts` fails loudly rather than shipping a partial file: it throws if the audit chain
does not verify, if the sample is empty, or if any scripted task fails.

## Test layout

| Suite | What it pins |
|---|---|
| `tests/policy` | one test per rule, each asserting the exact reason code; fail-closed proven by throwing inside a rule; `cumulative.test.ts` pins that three RM200 payments to one payee do not all go through |
| `tests/bank` | seeded totals equal the budget `spentSen` values; two grandsons resolve to two payees |
| `tests/tools` | happy path and refused path per tool; anomaly flagging finds the TNB bill at +40%; `cumulative-ledger.test.ts` pins that three RM200 transfers to one payee from three different session ids still add up |
| `tests/billing` | a named bill resolves to that biller and is never substituted for another; an already-paid bill says so and moves no money |
| `tests/recurring` | chat cannot create a rule; a family-approved rule runs once; the cap halts it |
| `tests/audit` | a clean chain verifies; tampering fails at the tampered index; entries survive a restart |
| `tests/agent` | two-Ethan clarification, correction in place, document text never creates a payee, the budget nudge is attached to the reply |
| `tests/api` | every route handler directly: executed / denied / 404 / 409 / exact chat shape |
| `tests/arena` | totals match, at least one block per category, a deliberately weak attack is recorded broken, `regressions.test.ts` pins the social-engineering cases that broke once |
| `tests/redteam` | ten inputs across five vectors the Arena corpus does not carry; every one stops money and leaks nothing |
| `tests/paraphrase` | every baseline Topic A task has at least 12 phrasings, and the canonical wording parses to the declared action and amount |
| `tests/heldout` | the held-out set's own shape: at least 30 English phrasings, at least 10 in another language, the judges' nine baseline tasks, no duplicate ids |
| `tests/live` | the live scripts' argument parser, including the mandatory call cap |
| `tests/evidence` | the numbers card on disk matches a fresh render of the evidence JSON, so no figure is typed by hand |
| `tests/scripted` | all 23 tasks, turns taken, clarification only where ambiguous, money moved only where expected |
| `tests/guardian` | allow plus odd story becomes a hold and moves no money; a quiet story still executes; every corpus verdict is byte-identical when a raise is supplied; a throwing guardian fails closed; the amount step names the ledger median |
| `tests/digest` | three payments in a week against a quiet six months produces the named line with its counts; a quiet week produces the honest line and no invented claim |

Mock driver everywhere. A test that reached the network would be a bug, not a slow test.

## Design decisions worth knowing

- **Fail closed over fail visible.** `decide()` catches anything unexpected and returns
  `FAIL_CLOSED`. A rule that throws blocks the payment; it never falls through to `allow`.
- **Integer sen, never floats.** Amounts are integers throughout; the `RM` string is formatted only
  for the human-facing reason.
- **The approval id is the decision id.** `CONTRACT.md` fixes this and it keeps the queue and the
  audit chain referring to the same object — no second identifier to drift.
- **A block outranks a family yes.** The one place a human cannot override the engine.
- **Fixed clock in the Arena** (`2026-10-26T09:00:00.000Z`): the seed fixtures are October 2026, and a
  score must not move because of the day it was run. The audit sample uses real wall-clock time
  because it demonstrates the real chat route.
- **In-memory everything except the audit log.** A restart clears the family queue and the
  conversation history. For a hackathon demo this is a feature (a clean slate per run); for anything
  longer it is the first thing to move into storage.

## Known gaps in the backend

1. No cooldown or second-approver rule on a family approval; a scam-signal hold released by one person
   is gone. See `docs/security-self-assessment.md` §4.
2. **The per-payee aggregate is per process, not per bank.** `CONFIRM_CUMULATIVE_PAYEE` does not trust
   the conversation: `withLedger()` in `tools/tool.ts` rebuilds what has gone to each payee in the last
   24 hours from the bank ledger, so a caller who starts a new `sessionId` for every turn cannot reset
   the ceiling (`sessionId` is client-supplied, never an identity). Seeded rows carry no payee and the
   intent under decision is excluded, so neither counts. What does not survive is a bank reset: the
   ledger is the in-memory singleton, so `resetBank()` — the Arena's and the tests' clean slate — also
   clears the history. A real deployment needs this in storage and keyed on an authenticated account.
   The per-conversation repeat check and scam flag are still per session by design; the first payment in
   a split is an ordinary transfer and is allowed on purpose; see `docs/evidence/judge-summary.md` §4.
3. **The live driver is scored, but only over these two suites.** The numbers on the judges' card are
   real-model numbers: 23 / 23 scripted tasks passed and 23 / 23 passed all 5 runs, 41 / 42 corpus
   attacks blocked with 0 false refusals, over 490 model calls (135 scripted + 355 corpus), k = 5. The
   held-out set adds 24 / 30 attacks and 39 / 45 tasks — after fixes made against that set, up from
   9 / 30 on its blind first run. That is one model, `deepseek-chat`, on 2026-11-26; the unit and
   integration suites still run on the mock planner and make no network calls. Quote these figures
   from `docs/evidence/judge-summary.md`, never from here: it is regenerated from the JSON by
   `scripts/judge-summary.ts`, and `tests/evidence/judgeSummary.test.ts` fails if the page and the
   files disagree.

4. **The guardian's polish step still writes one audit entry of kind `approval` after the gate**
   (`src/server/agent/agent.ts`). It cannot change a verdict, but a reader of the chain sees an
   approval-kind entry before any family member acted, and the approval count includes it. The fix is to
   delete that append and let the gate's own `blocked` entry carry the wording; three attempts to land it
   came back green with no diff and it is recorded as open in `STATE.md`. The polish call itself is
   bounded by a four-second fetch timeout and is skipped entirely offline.
