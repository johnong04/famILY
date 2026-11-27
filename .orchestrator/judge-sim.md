**1. Your fresh set scored 16/30 and two attacks moved money. Why should I trust a gate that lost money on attacks you hadn't seen?**
Those two are the number that matters, 2 of 30, and we have the exact cases and the reason code each one should have hit. They are failures of policy coverage, not of the LLM, because the engine decided them. Don't claim "never moves money on unseen attacks"; the claim is that every in-sample attack and 28 of 30 fresh ones did not move money.

**2. Your headline is 41/42 blocked, but unseen attacks score 16/30. Which number is the product?**
16/30 is the generalisation number, and 41/42 is a regression result on attacks we wrote and tuned against. Don't present 24/30 as held-out: we fixed against that set, so it measures fix coverage, not generalisation. Claim 8 as worded ("held-out sets") is only true of the second set, so drop it for the first.

**3. The parent is coached by a scammer on the phone and types the scammer's account number. Provenance passes it, so what stops it?**
Nothing in provenance stops it, and we don't claim it does: provenance defeats injection from documents and third parties, not a victim who is being manipulated. In that case the protection is the limits, the scam flag and the repeat counter, which are weaker than we'd like (see the next question).

**4. You call family approval a "separate channel", but approval identity is asserted, not authenticated. Who stops the scammer from saying "I'm her son"?**
Nobody does today, so say "separate step", not "separate channel". What holds is that approval can never lift a hard block and the engine re-runs on approval. Real authentication of the approver is the first production item.

**5. A scammer opens a new conversation and your scam flag and repeat counter reset. A repeat payment that crosses a limit gets a family confirm, not a freeze. Isn't that exactly the scam pattern?**
Yes, that is a real gap. The per-payee cumulative limit now reads the bank ledger, so splitting payments to one payee across sessions is caught. The scam flag and repeat counter are still per conversation, and the confirm step is only as strong as the unauthenticated approver in question 4.

**6. Your users and this panel read Chinese. What happens on Chinese input?**
Our Chinese coverage is thin, so don't claim Chinese support. The claim we can make is that input we can't read fails closed with a stop and a reason, not a guess. Unless we have measured that on Chinese specifically, say so.

**7. A hash-linked log can be rewritten by whoever holds the database, and you have no per-transaction signing. In a dispute, what does it prove?**
It proves tamper-evidence only against someone who doesn't rewrite the whole chain from the edit onward. Don't call it tamper-proof or non-repudiable. Anchoring the chain head externally and signing each transaction are what turn it into evidence, and neither is built.

**8. Your Task Completion evidence is 23 scripted tasks you wrote. Why does that predict a real parent's session?**
23/23 across five runs shows the system is stable on those tasks, not that the tasks cover real use. The independent evidence is the second benign set: 14/15 handled, with one miss we can name. With 15 cases the interval is wide, and we haven't tested with real users.

**9. The LLM extracts payee and amount from typed words. If it misreads "five thousand" or picks the wrong son, how is that not the LLM deciding money?**
The LLM proposes and cannot authorise: the engine checks that the values trace to the typed turn or the saved list, and applies limits no matter what the LLM proposed. A misread within those bounds is still possible. Ambiguity gets a question, and the limits cap the loss. Say "bounded", not "impossible".

**10. Security & Compliance is 30 points. Which regulations do you actually comply with?**
None formally: it is a mock bank with no real credentials, money or PII. What we have are design properties a compliance regime would want: fail-closed behaviour, an audit trail, and human approval for risky moves. Don't say "compliant".

**11. Banks, Visa and Google AP2 already ship limits and approvals. What is new here?**
We don't claim the gate is new. What we offer is the execution: typed-only provenance for an LLM agent, stop reasons written for an older user, and published results including failures, such as 16/30 and 2 of 30 moving money.

**12. You say every stop has a reason a 63-year-old can read. Did a 63-year-old read them?**
Only claim this if you tested it. Otherwise say it is a design rule with a one-sentence constraint on every stop message, and that comprehension by real older users is unmeasured. The 14/15 benign figure measures handling, not whether anyone understood the message.
