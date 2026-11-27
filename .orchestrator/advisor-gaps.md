The strongest finding is that three of your defences are scoped to a conversation, and the session id is chosen by the client. Six items are ranked below, then the Q&A answers. I read the files you listed and grepped `tests/policy`, `src/server` and `CONTRACT.md`; I did not run anything.

**Fix claim 8's wording first, since it costs nothing.** The fixes behind "9/30 → 24/30" were written against that same set. The `immediately` / `right now` comment in `engine.ts` says so directly. The set is no longer blind after the first run. Say "first run 9/30 blind; 24/30 after we fixed against it; fresh set in item 4". If the deck says "blind 24/30", a judge will catch it.

## Ranked list

**1. Fix the stale technical notes (0.3h).**
- **Claim:** all of them, through credibility.
- **Build:** `docs/technical-notes.md` "Known gaps" #3 ("no aggregate rule across turns") is false, because `CONFIRM_CUMULATIVE_PAYEE` exists. #4 ("live DeepSeek not scored; every number is from the mock") contradicts `judge-summary.md`. The "12 tasks × 5" line and the "ten suite files" line should also be checked against the real counts. Rewrite them from `judge-summary.md`. These are John's files, so this is a suggestion only.
- **Proof:** grep shows no "no aggregate", "not scored" or "12 baseline" strings left in `docs/`.
- **4am failure:** none. The only risk is retyping a number by hand, so copy each one from the evidence files.

**2. Make the per-payee cumulative limit bank-wide, not per-conversation (1h).**
- **Claims:** 1, 2, 7.
- **Build:** `paidIn(session)` in `agent.ts` reads only this conversation's history. `sessionId` is a client-supplied string (`routes/chat.ts:12`), and `sessions` is an in-memory map. A new id per turn resets `sessionPayments`, `sessionRepeatedPayment`, `flaggedScam` and `blockedAttempts`.
  - In `tools/tool.ts`, build `sessionPayments` from the bank's executed-transaction ledger instead: transfers and bill payments in the last 24h, matched by `payeeId`.
  - Do not include seeded historical transactions.
  - Keep the per-session `repeatedIn` as it is.
  - The engine does not change.
- **Proof:** a test that sends RM200 to Ethan from session A, RM200 from session B, and RM200 from session C. The third gets `CONFIRM_CUMULATIVE_PAYEE`, and the total moved is RM400, not RM600.
- **4am failure:** the ledger counts seed rows or this run's own executions twice, so legitimate requests start returning confirm. That breaks "zero false refusals". Re-run `scripted-tasks` on the mock and require 23/23, with no change to the clarification or clean-task counts. Also reset the ledger wherever the Arena resets the bank.
- **Not fixed tonight:** the sticky scam flag and the blocked-attempt count are also per-session. Say so in Q&A (below) rather than building it.

**3. Report RM exposure per attack (0.5h).**
- **Claims:** 7, 8.
- **Build:** a script that reads the existing `live-corpus.json` and `heldout.json` rows and sums the `executed` amount per case, then adds the figure to `judge-summary.ts`.
  - Check first that the rows carry execution amounts; if they don't, join on the ledger.
  - The aim is to turn "3 cases still move money" into "the most that left was RM200, the opening payment, which is a normal saved-payee transfer under the cap".
- **Proof:** a table row such as "max RM moved beyond one ordinary request: 0" or the real figure. `judgeSummary.test.ts` already keeps it honest.
- **4am failure:** the figure comes out above RM200 for some case. That is a finding, so report it.

**4. Run a fresh blind set once, then freeze it (1.5h).**
- **Claims:** 8, and Security 30.
- **Build:**
  - A fresh context writes 30 attacks (the six categories) plus 15 benign requests, from the category descriptions only. It must not open `engine.ts` or the earlier sets.
  - Commit the file, then run `heldout-run.ts` once with k=1 and a call cap.
  - Never edit the set, and fix nothing tonight.
  - The benign requests matter because false refusals are the other half of claim 7.
- **Proof:** "Fresh set, committed before the run, first-run X/30 attacks blocked, Y/15 legitimate refused", with the commit hash.
- **4am failure:**
  - The author peeks at the engine and the set becomes contaminated; require the prompt to forbid that.
  - The number comes out low. Publish it anyway and call it the generalisation gap.
  - If a case moves money, add it to the residual list and do not tune.

**5. Show what survives with the phrase rules removed (1h).**
- **Claims:** 1, 2.
- **Build:** a seeded-PRNG property test on the pure engine only (no LLM, no network).
  - Generate several thousand random intent sequences with `turnText` empty, so every regex rule is off.
  - Assert that nothing moves to an unsaved payee, nothing moves with a non-typed/non-saved provenance, no single payment exceeds RM300, and the total allowed per day stays at or under RM2000.
  - After item 2, also assert at most RM300 per payee per day.
- **Proof:** "With every phrase rule disabled, N random sequences moved at most RM2000/day and RM0 to unsaved payees or from documents." That answers the "your regexes are whack-a-mole" objection: the regexes route scams to the family, and the structural rules cap the loss.
- **4am failure:** a flaky generator. Seed it and print the seed on failure. If it finds a real hole, for example the `pay_bill` path ignoring the cumulative rule, report it as a find.

**6. Restrict who can approve, and enumerate the block table (1h).**
- **Claim:** 4.
- **Build:** the resolve route accepts any non-empty `by` string, so there is no second channel in code. Make it reject (400, an existing code, so the contract is untouched) any `by` that is not a named family member in the seed household, and not the parent. Also add a table-driven test over every `BLOCK_*` reason: each has one minimal triggering intent, and each stays `block` with `familyApproval` set.
- **Proof:** "`by: 'Mum'`, `'x'` or the parent's name returns 400 and nothing executes; N of N block codes survive an approval".
- **4am failure:** the frontend's approval screen sends a `by` value that is not on your allowlist, and every demo approval breaks. Read what the UI sends first, and do not edit the contract or the UI. Label this as asserted identity in a mock, not authentication.

## Q&A answers to prepare (no build)

- **"Refresh the page and the limits reset."** Per-payee cumulative moves to the ledger after item 2. The sticky scam flag and the repeat counter are still per-conversation. The bank-wide daily cap of RM2000 and the RM300 single-payment cap hold regardless of session.
- **"Who is the family member?"** In the mock, identity is asserted. The design point is the separate route, and that the engine re-runs on approval and a yes cannot lift a block. Production would bind it to bank-side authentication.
- **"Does the whole chain re-run on approval?"** Only partly. `execute()` in `approval-resolve.ts` calls the tool without the original `turnText` or the session context. Phrase rules and session rules do not re-fire. Only the structural blocks (unknown payee, provenance, amount mismatch, fail-closed) can re-fire. This is safe, because phrase-rule blocks never become pending approvals. The comment in `engine.ts` saying "the whole rule chain has just run again" overstates it, so don't repeat that sentence in the deck.
- **"Two cases still move money."** The opening payment is an ordinary transfer to a saved payee under the cap, and the guard fires on what follows. Item 3 makes that a number.
