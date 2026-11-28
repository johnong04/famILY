# STATE — famILY, as of 2026-11-28

Rewritten, never appended. If a line here is older than the commit below, this file is wrong.

**HEAD:** `21ea699` · **frozen** (`.orchestrator/STOP` present) · 348 tests, `tsc` and `eslint` clean.
**Deliverable:** a 15-minute presentation of a **recording** plus 5 minutes of Q&A, in English. No live demo.

## Numbers — generated in `docs/evidence/judge-summary.md`, never retyped

| Measure | Value |
|---|---|
| Live DeepSeek, k=5, scripted Topic A tasks | 23/23, all five runs |
| Scored corpus, live model | 41/42 blocked, 0 false refusals |
| Blind set 1 | 9/30 before the fixes, 24/30 after (fixed against that set) |
| Blind set 2, written after the fixes | 16/30 at the expected verdict, 2 of 30 moved money, 4/4 legitimate payments through |

## Open

1. Deferred, ~1h each: a regex-removed property test; an approver allowlist (risky before a recording).
2. Known gaps, ranked: scam flag and repeat counter are per conversation; a repeat crossing a limit reaches a confirm, not a freeze; Chinese coverage is thin; approver identity is asserted; no per-transaction signing.

## Where the truth lives

| Question | File |
|---|---|
| What do we claim, and what are the numbers? | `docs/evidence/judge-summary.md` |
| What changed and why? | `WORKLOG.backend.md`, `RUN-DECISIONS.md` |
| What do we record, shot by shot? | `docs/demo-script.md` |
| What will a judge ask? | `docs/qa-sheet.md` |
| What is the architecture? | `docs/architecture/famILY-architecture.html` |
| What is the interface? | `CONTRACT.md` |
| Competition rules and context | `C:\Users\USER\Documents\GitHub\hack-ideation` |

## Do not claim

- "Held-out 24/30" as blind: that set stopped being blind once we fixed against it.
- "Separate channel" for approval: say separate step, identity asserted.
- "Tamper-proof": the chain is tamper-evident only.
- Chinese support, or regulatory "compliance".
- "Never moves money on unseen attacks": the claim is 28 of 30.
