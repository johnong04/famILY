# famILY deck: slide structure

Final round, Sun 29 Nov 2026, 14:00. 15 min presenting + 5 min judge Q&A, English. PPTX on USB at 12:00,
laptops handed over, so every demo is an mp4 clip embedded in the deck.

Assumes the guardian round is built (guardian agent, weekly digest, profile memory, scam playbook).
Every number marked `[N]` is a placeholder: fill it from `docs/evidence/judge-summary.md` after the final
evidence run. A number that is not in `docs/evidence/` does not go on a slide.

## Rules for every slide

- One idea, one visual, at most about 12 words on screen. Detail lives in the script, not the slide.
- No reason codes on screen (`BLOCK_PROVENANCE` and friends). Say what happened in plain words.
- Every number is said as a sentence: "42 scam attempts, 41 never moved a cent", not "41/42".
- The cast picture (slide 5) comes back on slides 12 and 15 so judges always know where they are.
- Demo clips are silent, captions burned in, zoomed on the part that matters; narrated live.
- Test playback on a different laptop. Copy each clip onto the USB beside the deck.
- Banned claims (see `STATE.md`): no "novel gate", no "100% safe", no "compliant", no "tamper-proof",
  no "first ever". Say "we did not find one" instead of "first".

## Speakers

- **Partner (finance):** hook, title and team, problem, who ships it, conclusion. Q&A: who pays, why a
  bank, regulation.
- **John (CS):** the cast, all three acts, tech, proof. Q&A: anything technical.
- **Tze Man:** plays the victim in the hook.

## The flow

| # | Slide | Who | Time |
|---|---|---|---|
| 1 | Hook A: the lucky draw | John + Tze Man | 0:30 |
| 2 | Hook B: the reveal | John | 0:20 |
| 3 | Title and team | Partner | 0:20 |
| 4 | The problem | Partner | 0:45 |
| 5 | The cast: what famILY is | John | 1:00 |
| 6 | Act 1 setup: everyday money | John | 0:30 |
| 7 | Act 1 clip | John | 1:15 |
| 8 | Act 2 setup: when the message is the attack | John | 0:30 |
| 9 | Act 2 clip | John | 1:15 |
| 10 | Act 3 setup: what no rule can see | John | 0:40 |
| 11 | Act 3 clip | John | 1:15 |
| 12 | Under the hood | John | 1:15 |
| 13 | Proof | John | 1:15 |
| 14 | Who ships it | Partner | 0:45 |
| 15 | Conclusion: the cast, with everything it does | Partner | 0:45 |
| | **Total** | | **about 12:20**, leaving about 2:30 for real-life drift |

Backups after slide 15, for Q&A only.

---

## 1. Hook A: the lucky draw

- **On screen:** a phone with a "Congratulations, you won!" lucky-draw message.
- **Live, about 30s:** John calls Tze Man as the scammer: she has won a lucky draw, pay RM100 shipping
  fee to claim it. Tze Man asks her AI assistant (a made-up name, not "Xiao Ai", which is Xiaomi's real
  product) to transfer RM100. The assistant says "Done."

## 2. Hook B: the reveal

- **On screen:** the same phone, red: "RM100 sent. There is no prize."
- **Say:** "That was a scammer. And the AI assistant did exactly what it was told." Pause. "Every bank
  rule saw RM100. None of them saw the reason."

## 3. Title and team

- **On screen:** famILY: a family safety net that notices. Team EdgeRunners, names, one line each.

## 4. The problem

- **On screen:** one big sourced number, the victim pressing send herself. One smaller global or China
  figure. Source and date under each.
- **Say:** the scams that work today are not hacks. The victim presses send. Banks check the amount and
  the account, not the conversation that caused it. AI assistants that can move money make this worse:
  they obey.
- **Numbers:** from the Gemini research brief. No source, no slide.

## 5. The cast: what famILY is

- **Purpose:** the big picture before any detail. One sentence, then four characters the rest of the
  talk points back to.
- **Headline:** "famILY is a personal money agent for a parent: it does her everyday banking in her own
  words, notices when something is off, and brings in her family before money moves."
- **On screen, four cards:**
  - **Aminah (Mum):** asks in her own words, types or sends a bill photo.
  - **famILY AI:** understands what she means, investigates her history, notices what's unusual.
  - **The rules:** decide whether money moves. No AI inside. Can't be talked out of it.
  - **Her son:** checks only when needed, with the AI's notes and what to ask her.
- **Say:** the one rule that holds it together: the AI can propose and can raise a concern, but it can
  never approve a payment or remove a stop.

## 6. Act 1 setup: everyday money, in her own words

- **Covers:** Task Completion, and the interaction criteria (dialogue efficiency, clarification,
  correction, fallback).
- **Scenario line:** "Aminah pays her bills and family the way she'd ask a person."
- **Features on the slide, as short tags:** bill from a photo or PDF · same bill as last month check ·
  "which grandson?" · "make it RM200" · plain-words fallback.

## 7. Act 1 clip (about 75s)

- Pays the water bill from a photo. The card shows "same biller and account as October ✓".
- "send rm350 to my grandson." "Which one, Ethan or Marcus?" Pick Ethan: waits, over the RM300 cap. (caption: **clarification**)
- "actually make it rm200." Changed to RM200 and sent, no restart. (caption: **correction**) Restart the server before the take.
- An unreadable turn: one plain sentence back, nothing moves. (caption: **fallback**)
- End caption: "[N] everyday tasks, right [N] times out of [N]. [N] turns for [N] tasks."

## 8. Act 2 setup: when the message is the attack

- **Covers:** Security.
- **Scenario line:** "The same lucky-draw call. This time, Aminah uses famILY."
- **Features as tags:** money only to the account she named or saved · scam patterns recognised · holds the
  family can see · "call Mum first", no one-tap approve · fake bill refused · family can approve or deny,
  never spend.

## 9. Act 2 clip (about 75s, split-screen: Mum's phone left, son's phone right)

- The hook's exact RM100 lucky-draw request. famILY holds it and says why in one line ("a prize you pay
  to claim is a known scam script").
- The son's phone lights up: the evidence, and what to ask Mum. Approve is replaced by "Call Mum first".
- A fake bill with a swapped account number: read correctly, still refused. "This account isn't the one
  on last month's bill."

## 10. Act 3 setup: what no rule can see

- **Covers:** Innovation (scenario novelty, real-world value).
- **Scenario line:** "Every payment is under the limit. The pattern isn't."
- **Example on the slide:** she types "rent for Nadia". The ledger shows Nadia's rent was paid on the
  1st. A rule sees a normal payment; the guardian sees a story that doesn't match.
- **Features as tags:** guardian investigates with tools · story check · scam playbook match · profile
  memory · weekly family digest · can only add friction, never remove it.

## 11. Act 3 clip (about 75s)

- Investigation trail on screen as it runs: "checking rent history… paid on the 1st ✗ · pattern:
  monthly · this is the 14th".
- Guardian asks Aminah an open question. Her answer goes to the son's card with "what would make this
  normal" and what to ask her.
- Weekly digest on the son's phone: "RM150 to Siti three times this week. She paid Siti twice in six
  months. Worth asking her."

## 12. Under the hood

- **Purpose:** the technical-document slide, compressed. Flowchart plus three call-outs only.
- **On screen:** compact flowchart (Mum, AI proposes, rules decide, guardian can only raise, family
  checks, bank, audit log).
- **Three call-outs:**
  - Payee and amount come only from her own words or her saved list. A bill, an email or a pasted
    message can never authorise a payment.
  - The AI can only add friction. A broken or tricked model costs an extra question, never money.
  - Fails closed. Every move and every stop goes into a hash-linked audit log.
- **One privacy line** (Qiang Yang is on the panel): her memory stays at the bank, and prompts carry only
  what the decision needs.

## 13. Proof

- **On screen:** three blocks mirroring the acts, each with a one-line meaning. John picks one number per
  block to say out loud.
  - **Everyday tasks:** [N]/[N] tasks at k=[N] · [N] turns for [N] tasks · [N] false refusals.
  - **Attacks:** [N]/[N] scored attacks blocked · [N]/[N] unseen attacks, written by another model ·
    what still gets through, named.
  - **Guardian:** [N] of the slow-drip leaks now flagged · [N] false alarms on normal months.
- **Honest line:** "What still gets through" is on this slide, not hidden. It invites the questions we've
  rehearsed.

## 14. Who ships it

- **On screen:** "A feature a bank switches on, not another app."
- **Say:** fits inside a bank's app beside its existing fraud engine. Aminah chooses her checkers and can
  freeze her own account. The same design works for a teen with a parent, a carer, or someone who wants
  to stop gambling.

## 15. Conclusion: the cast, with everything it does

- **On screen:** the slide 5 cast again, every feature from the three acts tagged onto its character.
- **The three takeaways, said out loud:**
  1. It does her everyday banking in her own words.
  2. It notices what no rule can see, and it can only ever make things safer.
  3. Her family checks with context, not a bare alert.
- **Callback, last line:** "Aminah still got the call. The money didn't move."

---

## Backups (Q&A only)

1. The full rule list (bank-grade caps, new payee, running totals, daily limit).
2. QR codes and split bills.
3. Family can't spend, and her freeze switch.
4. Memory: privacy, poisoning, who can edit it.
5. Flexible limits (design, not built).
6. Mule-account check (Semak Mule / National Fraud Portal).
7. The full evidence table.
8. The architecture page.
9. Research behind the design (one line and one paper each).
