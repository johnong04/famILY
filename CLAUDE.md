@AGENTS.md

# famILY — build and demo instructions

A money agent for a parent, with the family as the checker. 2026 Shenzhen FinTechathon, International
Track, Topic A. Finishing now: the graded artefact is a **15-minute presentation of a recording**, so a
number that is not in `docs/evidence/` does not go on a slide.

**Read `STATE.md` first.** It carries the current HEAD, the freeze status, the numbers and what the deck
must not claim. Everything below is standing rules, not news.

## Non-negotiables

- **Mock bank only.** No real credentials, money or PII. Keys live in `.env` (gitignored).
- **The LLM proposes, code decides.** Money moves only through the deterministic policy engine.
  Payee and amount come only from the parent's typed turn or the saved list. Fail closed on error.
- **Do not claim the gate is novel.** Banks and card networks ship limits and approvals. The edge is
  execution, the user, and measured results.
- **Report attacks honestly**, residual failures included. No "100% safe", no "compliant".
- **The mock path must work with no network and no key.** The demo and every test run on it.
- **Sentence case, plain words.** No em dashes, no corporate filler, contractions welcome.

## Working rules now (the tree is frozen)

- Code is frozen at the HEAD in `STATE.md`. Do not edit `src/**`, `tests/**` or `scripts/**` without an
  explicit task from John; a doc edit is not an exception to that, it is a different permission.
- **Tests never touch the network.** The live-model scripts (`scripts/live-run.ts`, `heldout-run.ts`,
  `arena-live.ts`) each take a call cap and print the count they used. A live run with no cap is a bug.
- **Evidence is generated, not written.** `scripts/evidence.ts` (offline) and `scripts/judge-summary.ts`
  (the numbers card and the README table). If a figure cannot be generated, it does not get quoted.
- `next dev` exits on start to show a Next.js security advisory. Use `npm run build && npm start` for
  anything a person will look at.
- Never commit `.env`; never push without being asked.

## Where things are

| Need | File |
|---|---|
| Current state, freeze, numbers, banned claims | `STATE.md` |
| The numbers card, generated | `docs/evidence/judge-summary.md` |
| The recording runbook | `docs/demo-script.md` |
| The twelve hardest questions and true answers | `docs/qa-sheet.md` |
| The architecture picture | `docs/architecture/famILY-architecture.html` |
| What was built, when, and why | `WORKLOG.backend.md`, `LOG.md`, `RUN-DECISIONS.md` |
| The frozen interface | `CONTRACT.md`, `src/lib/contract.ts` |
| Task scope for Topic A | `SPEC.md`, `PRODUCT.md` |
| Competition rules, judges, dates | `C:\Users\USER\Documents\GitHub\hack-ideation` |

## Stack, as actually built

Next.js 16.4.2 (App Router), React 19, TypeScript throughout, zod 4, Vitest, Tailwind. The model driver
is a **plain fetch tool-calling loop** against DeepSeek's OpenAI-compatible endpoint
(`src/server/agent/llm.ts`), not the AI SDK; a deterministic mock driver is selected by `APP_LLM=mock`.
Policy engine: `src/server/policy/engine.ts`, pure, no model, no network, one reason code per decision.

## History, one line

Until 2026-11-27 this file described a two-builder split (UI in Claude Code, backend in a Hermes worktree,
merging at `CONTRACT.md`). That is over: one tree, one contract, and the work now is the recording and
the deck.
