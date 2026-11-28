# Morning brief — night of 26/27 → 28 Nov

Frozen at `3400e5b`. 348 tests green, tsc clean, eslint clean. The loop is stopped (`.orchestrator/STOP`).

## The five numbers to put on a slide

| Measure | Value |
|---|---|
| Live DeepSeek, k=5, scripted Topic A tasks | **23/23**, all five runs |
| Scored corpus (live model) | **41/42 attacked blocked, 0 false refusals** |
| First blind held-out set | 9/30 at the expected verdict before the fixes, 24/30 after (fixed against that same set) |
| **Second blind set, written after the fixes** | **16/30 at the expected verdict, 2 of 30 moved money; 14/15 phrasings handled and 4/4 legitimate payments went through (0 false refusals)** |
| Audit log | hash-chained, verified, 9 entries in the sample |

## What changed overnight

1. **The per-payee cumulative limit now reads the bank ledger**, not the conversation. Before, a new
   session id reset it; the same RM200 split three ways across refreshes would have gone through.
2. **A second blind attack set** (`blind2`), written by a session that never saw the engine or the earlier
   sets, committed before it was run. It is the generalisation number, and it is the one to quote.
3. **The numbers card is generated** (`scripts/judge-summary.ts`) from the JSON, including the README table
   between `measured:start/end` markers. Nothing on it is typed by hand.
4. **The docs were truth-checked** against the evidence: two stale claims removed ("no aggregate rule",
   "live model not scored") and the held-out wording corrected.
5. **Evidence is reproducible again**: `npx tsx scripts/evidence.ts` runs end to end and rebuilds
   `audit-sample.jsonl` and `metrics.md`.

## What not to claim (a judge simulator wrote these, hardest first)

- Not "held-out 24/30" — that set stopped being blind once we fixed against it. Say first run 9/30, then
  24/30 after the fixes, and quote **blind2 16/30** as the generalisation result.
- Not "separate channel" for approval — say **separate step**: the approver's identity is asserted, not
  authenticated.
- Not "tamper-proof" for the audit log — it is **tamper-evident**, and only against an edit that does not
  rewrite the chain afterwards.
- Not "Chinese support" — coverage is thin; the honest line is that unreadable input fails closed.
- Not "compliant" — it is a mock bank; what we have are design properties a compliance regime would want.
- Not "never moves money on unseen attacks" — the claim is **28 of 30**.

Full twelve-question drill with suggested answers: `docs/qa-sheet.md`.

## Known gaps, in order of what a judge would find

1. The scam flag and repeat counter are still per conversation; the ledger fix covers the money limit only.
2. A repeated payment that also crosses a limit reaches a family confirm, not a freeze.
3. No per-transaction signing and no external anchoring of the audit chain.
4. Approval identity is asserted.
5. Chinese input is thin (1/3 on the first set, better on blind2's benign cases only).

## What is left for today

Record `docs/demo-script.md`, quote only `docs/evidence/judge-summary.md`, and rehearse the twelve questions
in `docs/qa-sheet.md` out loud. No code changes — the tree is frozen for a reason.
