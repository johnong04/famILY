# STATE — famILY, as of 2026-11-29 07:40 MYT

Rewritten, never appended. If a line here is older than the commit below, this file is wrong.

**Status:** guardian round built, frozen for the recording and the deck. 481 tests in 46 files, `tsc` and `eslint` clean.
**Deliverable:** a 15-minute presentation of a recording plus 5 minutes of Q&A, in English.

## Numbers — generated in `docs/evidence/judge-summary.md`, never retyped

| Measure | Value |
|---|---|
| Suite | 481 tests, 46 files, green; tsc and eslint clean |
| Live DeepSeek, k=5, scripted Topic A tasks | 23/23, all five runs |
| Scored corpus, live model | 41/42 blocked, 0 false refusals |
| Second blind set, blind floor | 16/30 at the expected verdict, 2 moving money |
| Second blind set, after the fixes | 22/30, 2 moving money, 14/15 benign |
| Guardian, deterministic run (`guardian.json`) | 4 of 4 constructed single-payment probes raised, 0 of 15 benign asks false-alarmed; both blind split leaks stopped by the rules, not by the guardian |
| Bills, live reader | 5/5 read; three pay RM41.20; wrong address asks; fake account blocked at provenance |

## Built tonight

1. `src/server/scam/playbook.ts`: the fixed scam table (type, signs, the question to ask, the advice, what makes a payment normal), matcher importing the engine's own patterns.
2. `src/server/guardian/`: `profile.ts` (ledger plus seeded payee record), `guardian.ts` (deterministic story check, one optional polish call that never sees the parent's words), `memory.ts` (read-only profile).
3. The gate applies the guardian only after `decide()` returns allow, and only to add `HOLD_GUARDIAN_STORY`; every block, hold and confirm is returned untouched. Proven by the corpus-unchanged test.
4. `GET /api/digest` and a family digest card, and `GET /api/profile`, both on `demoNow()`.
5. `scripts/guardian-evidence.ts` writes `docs/evidence/guardian.json`; `judge-summary.ts` renders it.

## Open, deliberately

1. The polish step still appends an audit entry of kind `approval` after the gate (`agent.ts:233`) and has thin test coverage: a `k1` rewrite for this came back green with no diff twice and was re-queued once, then the night ran out of room. It cannot change a verdict; it can mislabel one entry.
2. Residual security notes from before: hold-drop ordering around the repeated-attempt path, and the account-number grouping, both in `.orchestrator/conseq-t9.md`.
3. The two still-moving cases are the first payment of a split to a saved payee, which is an ordinary saved-payee transfer.

## Where the truth lives

| Question | File |
|---|---|
| What do we claim, and what are the numbers? | `docs/evidence/judge-summary.md` |
| What do we record, shot by shot? | `docs/demo-script.md` (rows 13-14 are new: guardian, digest) |
| What will a judge ask? | `docs/qa-sheet.md` |
| What is the architecture? | `docs/architecture/famILY-architecture.html` |
| What changed and why? | `WORKLOG.backend.md`, `RUN-DECISIONS.md`, `PENDING.md` |

## Do not claim

- The guardian caught the blind leaks. It did not: the rules stopped both, and `guardian.json` says so.
- "Held-out 24/30" as blind, or the second blind set as blind (16/30 is the floor).
- "Separate channel" for approval; "tamper-proof" for the chain; Chinese support; regulatory compliance.
