# famILY — build session instructions

Hackathon build with a hard deadline: **2026-10-20 23:59 Beijing (UTC+8) = MYT**. Read [SPEC.md](SPEC.md) first; it is the locked spec (decided with John). **Start here:** (1) read SPEC.md including its *Competition context*; (2) give John a 10-line plan and wait for a go; (3) SCAFFOLD FIRST (create-next-app, deps, Vitest, `.env.example`, folder layout, one passing test), commit; (4) then policy engine tests-first. Work with John interactively: plan briefly, then build; do not re-open decisions in SPEC.md without saying why.

## Non-negotiables
- **Mock bank only.** No real credentials, real money or real PII anywhere. Never commit secrets: keys live in `.env` (gitignored), keep `.env.example` current.
- **The LLM proposes, code decides.** Money moves only through the deterministic policy engine. Provenance rule: payee/amount only from the user's typed turn or the saved-payee list. Fail closed on any error.
- **Write the policy engine and its tests FIRST (red, then green)**; the attack suite runs against the engine without needing the LLM.
- **Do not claim the gate is novel** in any doc (banks, Visa, Mastercard, Google AP2 ship limits/approvals). The edge is execution, the user, and measured results.
- **Report attack results honestly**, including residual failures. No "100% safe".
- Mock-LLM fallback must exist so the demo and tests never depend on the network.

## Stack
Next.js 16 + Vercel AI SDK (`ai` v7, `@ai-sdk/deepseek`) + zod 4 + SQLite/libsql + Vitest, TypeScript throughout. **Versions: install latest stable via the package manager and commit the lockfile. `ai` is v7 and older (v5/6) memory is stale, so check the installed version's docs with context7 before writing AI SDK code, and again whenever a call errors.** LLM: DeepSeek V4 Flash via API (key in `.env`).

## Scope discipline (7 hours)
Order in SPEC.md "Build order". Core gate, then agent loop, then UI, then Arena + attack suite, then artifacts. Cut polish before cutting the Arena or the tests. Stretch (on-chain anchoring) last, only with spare hours.

## Artifacts
Six deliverables (tech doc, deck, demo video, code+README, security self-assessment, execution evidence). Keep `docs/` for the tech document, security self-assessment, and execution evidence (attack results + audit log), written from real run output.

## Notes
- Competition source files and the decision log live in C:/Users/USER/Documents/GitHub/hack-ideation/ideas/fintechathon-2026/ (see SPEC.md). Append a one-line dated entry to its `log.md` after each major milestone.
- AI SDK fallback: if `ai` v7 friction exceeds ~20 minutes, call DeepSeek through its OpenAI-compatible endpoint with a plain fetch tool-calling loop; the LLM only proposes typed intents, so this is small.

## Two builders, one repo — scope (read before touching any file)
Two agents build in parallel. **Frontend = Claude Code** (this repo, branch `main`). **Backend = Hermes** (separate git worktree, branch `backend`). They meet only at `CONTRACT.md` + `src/lib/contract.ts` (written by Hermes; **frozen v1**: no field, shape, status-code or integer-sen change by anyone without John).

| Owner | Paths |
|---|---|
| Frontend (Claude) | `src/app/**` (pages and `api/**` stubs), `src/components/**`, `public/**`, `src/styles/**`, `src/lib/mock/**`, `tests/smoke.test.ts` |
| Backend (Hermes) | `src/server/**`, `tests/**` (except smoke), `scripts/**`, `.orchestrator/**`, `src/lib/contract.ts`, `CONTRACT.md`, `WORKLOG.backend.md` |
| John | `docs/**`, deck, video, registration, `SPEC.md`, `README.md`, this file |
| Shared, one-time | Scaffold (`package.json`, lockfile, configs) is Claude's, committed first. After that **only Hermes adds dependencies** (it needs `ai`, `@ai-sdk/deepseek`, libsql); Claude asks John before any new dep. |

Rules: never edit a path you don't own; if a foreign file must change, say so in one line and work around it. Frontend API route files are STUBS served from `src/lib/mock/` and start with `// STUB — replaced by the real backend at merge. Shape frozen by CONTRACT.md v1.`; the UI must change nothing above `fetch` when stubs are swapped for real handlers (merge: backend's `src/app/api/**` wins).
**Work logs, append-only, one owner each (so merges never conflict):** frontend → `WORKLOG.frontend.md`, backend → `WORKLOG.backend.md`. One dated line per milestone: what landed, files touched, anything the other side must know. Read the other's log before starting a task.
**Finding the contract:** it may land on `main` or only on branch `backend`; check `git show backend:CONTRACT.md` as well as the working tree. Never invent it.
**Gate on UI work:** Claude does NOT start any screen until John says go. Scaffold and the contract wait are allowed before that.
Commit small, on your own branch; never `git add -A` files you don't own; never commit `.env`.
