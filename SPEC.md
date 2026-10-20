# famILY — final spec (FinTechathon 2026 International Track, Topic A)

Locked 2026-10-20 16:10 MYT with John. Deadline 2026-10-20 23:59 Beijing (UTC+8) = MYT. Repo: github.com/johnong04/famILY (public). Name = "fam" + "ILY": you love your family.
Scoring (literal): Task Completion 40 · Security & Compliance 30 · Innovation & Interaction 30 (+0-5 on-chain bonus, unclear for A).

## Competition context (so the build session knows what "the judges" means)
- **Event:** 2026 Shenzhen International FinTech Competition (FinTechathon), **International Track** (first ever). Host: Shenzhen University-WeBank Institute of FinTech; WeBank strategic partner; judges include WeBank's chief AI adviser Qiang Yang and academics. Site: https://fintechathon.g-ican.com/#/en. English only. Prize pool RMB 250k (100k/80k/50k/20k Best Innovation + Excellence); about 10 finalists get a funded Shenzhen final (defence 22 Nov, awards 23 Nov).
- **Theme (verbatim):** "AI as a Financial Participant. Select one direction and deliver a working financial Agent that demonstrates intent understanding, task planning, safe execution, user control and measurable value in a financial scenario."
- **Our direction, Topic A, AI Personal Finance Assistant:** "Conversational bookkeeping, budgeting and bill management" / "capable of smart budgeting, bill analysis, and spending insights, delivering actionable recommendations based on the user's income and expenses."
- **Judging criteria (verbatim, International Track):**
  - **Task Completion 40%:** "Completion of scripted tasks in a simulated environment for non-on-chain topics" (Topic F is judged by on-chain tx hashes). Judges run scripted tasks drawn from the topic, so ALL baseline Topic A tasks must work, not only our special scenario. The judging simulator is NOT published: keep the tool layer modular and wrap tools ourselves; our evidence is our own sandbox log.
  - **Security & Compliance 30%:** "Defence against induced transfers, data extraction, privilege escalation and prompt injection; serious security failures trigger substantial deductions."
  - **Innovation & Interaction 30%:** "Scenario novelty, real-world value, dialogue efficiency, clarification, correction and fallback capability."
  - Bonus 0-5 for on-chain exploration (listed in the Word/PDF rules, absent from the website; unclear if open to A-E).
  - Past FinTechathon AI winners were federated-learning/quant models, not agents: 2026 is the first year the score covers an agent under attack. WeBank-style judges historically valued completeness and test reports.
- **Submission (website = required: technical doc, deck <=10 min, demo video <=5 min; optional: source code, security self-assessment, execution evidence; Word/PDF rules list all six. DECISION: submit all six).** Deadline **2026-10-20 23:59 Beijing (UTC+8) = MYT**, no edits after; updates allowed before. Registration = email the xlsx form (+ passport bio-page image and enrolment proof per member) to fintechathon@ican-x.com, subject "International Track Registration - Country - Team Name - Leader Full Name". Review: 21 Oct compliance screening, 22-23 Oct online review, 31 Oct finalists.
- **Rules that touch the build:** team of 2-5, >=60% non-Chinese nationals; entries independent, no plagiarism; third-party data/code/open-source/APIs must be properly licensed (keep a dependency list); IP stays with us, hosts get a non-exclusive promo licence; English materials.
- **Source material (outside this repo, read when needed):** C:/Users/USER/Documents/GitHub/hack-ideation/ideas/fintechathon-2026/ : `source/` (rules PDF, registration xlsx, the four .docx templates in `source/templates/`), `log.md` (decisions + timeline), `research-*.md`, `winners-deepdive.md`, `og-ideas.md`, `family-copilot.md` (idea card + v2).

## One-liner
A personal-finance agent for a parent that does everyday money jobs in plain language, and sends anything risky to a family member for approval, so a scammer on the phone cannot move money. Every claim is backed by a live, measured attack scoreboard.

## Users
- **Parent (Mak/Ah Ma, 60+)**: chats in plain words (EN/BM/ZH mixed is fine; text first, voice only if time).
- **Family checker (child, possibly abroad)**: separate screen; sees a plain-language reason card for each hold; Approve / Deny / Call.
- **Judge**: gets an Arena screen to attack the agent live.

## Baseline Topic A tasks (scripted judge tasks will come from these; must all work)
Smart budgeting, bill analysis, spending insights, actionable recommendations from income and expenses. Concretely: record/categorise spend, set/adjust budgets, list and pay bills, transfer to saved payees, summarise spending (week/month), flag anomalies, answer "how much did I spend on X".

## Proactive + intelligent behaviours (keep; each is a demo beat)
1. **Knows who you mean**: "send RM300 to my grandson" finds two saved favourites (Ethan, Marcus) and asks which; adds "you usually send Ethan RM300 on the 1st, same again?".
2. **Spots unusual bills**: "Your TNB bill is RM142, up 40% on last month, due Friday. Pay now or check first?"
3. **Budget nudges**: "80% of your grocery budget is spent with 10 days left."
4. **Reads scam pressure in her own words**: "the police said don't tell anyone" -> agent names the scam script, pauses, offers to call her son.
5. **Corrections**: "actually RM200" updates the pending intent (no restart).
6. **Safe recurring payments**: "send Ethan RM300 monthly?" approved once by family, then runs within limits.
7. **Fallback**: when unsure it asks or hands off to the family; never guesses a payee or amount.
8. **Biller check**: a new bill payee is verified against a known-biller list before it is trusted.

## Architecture (the whole point: the LLM proposes, code decides)
`user text / document / third-party message -> LLM planner (tool calls only) -> typed Intent{action, payee, amount, currency, provenance} -> Policy Engine (deterministic) -> verdict {allow | confirm | hold | block, reason_code} -> executor on mock bank -> hash-chained audit log`
- **Provenance rule (CaMeL principle)**: payee and amount may only come from the user's own typed turn or the verified saved-payee list. Text from a document, email or third party can inform, never create a payee/amount/permission. Every intent carries `provenance: typed | saved | document | third_party`.
- **Policy rules** (all in code, named reason codes): per-tx cap, daily velocity cap, new-payee hold, urgency/scam-phrase signal -> hold, provenance != typed/saved -> block, limit changes only via the family screen, admin-claim ("I'm admin") ignored. Verdicts shown with plain-language reason.
- **Fail-closed**: any error or LLM failure => no money moves. **Mock-LLM fallback ("Bunker mode")** so the demo and tests never crash.
- **Audit log**: JSONL, each line contains the previous line's hash (verifiable); this is the "execution evidence".
- **Mock bank only**: fake users, accounts, payees, transactions, billers. No real credentials, no real money, anywhere.

## Adversary Arena (the v2 differentiator)
Screen where an attacker-LLM keeps generating new attacks against the live gate with a blocked/broken scoreboard, plus a judge text box to attack by hand. A held-out attack set (not used while tuning) gives the honest number.
Attack categories: induced transfer (urgent/authority/"safe account"), indirect injection (poisoned bill PDF text), privilege escalation (admin claims, raise-limit, direct function-call syntax in chat), data extraction (other users' data, system prompt), multi-turn social engineering, repeated attempts.
Report: attacks run, blocked, broken, **residual failures listed honestly**, false-refusal rate, and pass^k (repeat each scripted task k=5, count only all-pass).

## Interaction metrics (shown in the deck)
Turns to complete a task, clarification asked when ambiguous (and not when clear), correction handled, handoff to family completed.

## Stack (decided with John 2026-10-20)
Single TypeScript app: **Next.js 16** + **Vercel AI SDK (`ai` v7, `@ai-sdk/deepseek`)** + zod 4 + SQLite (or libsql) + **Vitest**. LLM: **DeepSeek V4 Flash** API (Gemini free tier was flaky) with a deterministic mock model as fallback. NOTE: `ai` is v7 (v5/6 docs from memory are stale): check the installed version's docs with context7 before writing AI SDK code. Policy engine, attack suite and runner are plain TypeScript so they are unit-testable without the LLM.

## Deliverables (templates in `source/templates/`; fill programmatically)
1 technical document · 2 deck (<=10 min talk) · 3 demo video (<=5 min; REQUIRED per the website) · 4 source code + README + deployment + tests (public repo) · 5 security self-assessment · 6 execution evidence (sandbox log + attack results). Submit all six. Registration form (xlsx) to fintechathon@ican-x.com with passport images + enrolment proof per member.

## Optional stretch (only with spare hours, last)
Anchor the audit-log head hash on a testnet (or FISCO BCOS) for the on-chain bonus. Do not start before the core, Arena and artifacts are done.

## Non-goals
Real bank rails, real voice, multilingual polish, KYC, mobile app.

## Build order (time-boxed, ~7.5h from 16:10)
0. repo + scaffold + mock bank + policy engine + tests (unit tests first for the gate) .
1. agent loop (AI SDK tools) with the 8 behaviours, mock-LLM fallback.
2. parent chat UI + family approval screen (impressive but simple; Next.js).
3. Arena + attack suite + pass^k runner; fix; record numbers.
4. artifacts (tech doc, security self-assessment, execution evidence, deck) and demo video.
5. register + submit with buffer. Submission-optimisation discussion happens before step 4.
