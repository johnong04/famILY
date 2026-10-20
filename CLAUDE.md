# famILY — build session instructions

Hackathon build with a hard deadline: **2026-10-20 23:59 Beijing (UTC+8) = MYT**. Read [SPEC.md](SPEC.md) first; it is the locked spec (decided with John). Work with John interactively: plan briefly, then build; do not re-open decisions in SPEC.md without saying why.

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
