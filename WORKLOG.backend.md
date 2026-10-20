# WORKLOG backend

Append-only, one dated line per milestone.

- 2026-10-20 b1: `src/server/contract.ts` (re-export only of `src/lib/contract.ts`) and `src/server/policy/engine.ts` — pure `decide(intent, PolicyContext)`, rules: provenance not typed/saved → block BLOCK_PROVENANCE; >50000 sen per-tx → confirm CONFIRM_HIGH_VALUE; daily total >200000 sen → confirm CONFIRM_DAILY_VELOCITY; unsaved/unknown payeeId → confirm CONFIRM_NEW_PAYEE; else allow OK_WITHIN_LIMITS. `PolicyContext = { savedPayees, dailySpentSen, now? }`; `Decision.id = "d_" + intent.id` (deterministic, no clock). Tests: `tests/policy/engine.test.ts`, 13 green. Contract note for frontend: CONTRACT.md has no over-cap block code, so the RM500 per-tx cap routes to family approval (confirm), not block — nothing moves without a human. Unrelated: `npx tsc --noEmit` fails on `src/app/layout.tsx` `LayoutProps` until `npx next typegen` has run (generated `.next/types`, gitignored); the gate command should run typegen first on a clean checkout.

