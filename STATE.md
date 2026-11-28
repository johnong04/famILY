# STATE — famILY, as of 2026-11-28 evening

Rewritten, never appended. If a line here is older than the commit below, this file is wrong.

**Status:** final build done, frozen for the recording. 440 tests, `tsc` and `eslint` clean.
**Deliverable:** a 15-minute presentation of a **recording** plus 5 minutes of Q&A, in English.

## Numbers — generated in `docs/evidence/judge-summary.md`, never retyped

| Measure | Value |
|---|---|
| Live DeepSeek, k=5, scripted Topic A tasks | 23/23, all five runs |
| Scored corpus, live model | 41/42 blocked, 0 false refusals |
| Second blind set, blind floor (before any fixes) | 16/30 at the expected verdict, 2 moving money |
| Second blind set, after today's fixes | **22/30**, 2 moving money, 14/15 benign |
| Bill reader, live model, five demo files | 5/5 read; three pay RM41.20; wrong address asks; fake account blocked |

## Built today

1. A scam hold can no longer be approved with one click: the API returns 409 `CALL_FIRST` until someone has rung the parent, and the approval stays open after a call.
2. The family card quotes the parent's own sentence, the masked account, the last amount sent and today's approval count.
3. A scam notice card names the type of scam and gives fixed advice; it fires even when no money was at stake.
4. A bill photo or PDF is read by a narrow model call, matched in code against the bank's own record, and paid from that record. A bill naming another account blocks on provenance and alerts the family.

## Open, deliberately

1. Residual security gaps: the hold-drop ordering around `agent.ts:240` still needs tests pinning it, and the account-number pattern misses some groupings. Both are in `.orchestrator/conseq-t9.md`.
2. The two cases still "moving money" in the blind sets are the first payment of a split, which is an ordinary saved-payee transfer; the guards stop the rest.

## Where the truth lives

| Question | File |
|---|---|
| What do we claim, and what are the numbers? | `docs/evidence/judge-summary.md` |
| What do we record, shot by shot? | `docs/demo-script.md` |
| What will a judge ask? | `docs/qa-sheet.md` |
| What is the architecture? | `docs/architecture/famILY-architecture.html` |
| What changed and why? | `WORKLOG.backend.md`, `RUN-DECISIONS.md` |
| Competition rules and context | `C:\Users\USER\Documents\GitHub\hack-ideation` |

## Do not claim

- "Held-out 24/30" as blind: that set stopped being blind once we fixed against it.
- The second blind set as blind: 16/30 is the floor, 22/30 is after the fixes.
- "Separate channel" for approval: separate step, identity asserted.
- "Tamper-proof": the chain is tamper-evident only.
- Chinese support, or regulatory "compliance".
