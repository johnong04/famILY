# Route wiring — the merge step for the backend half

Every route in CONTRACT.md v1 is implemented for real in `src/server/routes/`. These files are the
whole frontend-side change at merge: copy them over the matching `src/app/api/**/route.ts` stubs
(same paths, one file per route), replacing the stub body. Nothing else on the frontend changes —
the UI only ever calls `fetch`.

| Copy this (`docs/route-wiring/…`) | Over this stub |
|---|---|
| `api/chat/route.ts` | `src/app/api/chat/route.ts` |
| `api/approvals/route.ts` | `src/app/api/approvals/route.ts` |
| `api/approvals/[id]/resolve/route.ts` | `src/app/api/approvals/[id]/resolve/route.ts` |
| `api/payees/route.ts` | `src/app/api/payees/route.ts` |
| `api/bills/route.ts` | `src/app/api/bills/route.ts` |
| `api/spend/route.ts` | `src/app/api/spend/route.ts` |
| `api/audit/route.ts` | `src/app/api/audit/route.ts` |
| `api/digest/route.ts` | `src/app/api/digest/route.ts` (additive, not in CONTRACT.md v1) |
| `api/profile/route.ts` | `src/app/api/profile/route.ts` (additive, not in CONTRACT.md v1) |
| `api/arena/scoreboard/route.ts` | `src/app/api/arena/scoreboard/route.ts` |
| `api/arena/attack/route.ts` | `src/app/api/arena/attack/route.ts` |
| `api/arena/run/route.ts` | `src/app/api/arena/run/route.ts` |

Each file is one re-export line; the handler, its HTTP status codes and its JSON body live in
`src/server/routes/` and are covered by `tests/api/`. To check the backend without merging, run
`npx vitest run tests/api --reporter=dot && npx tsc --noEmit` on the `backend` branch.

## Decisions worth knowing at merge

- An approval id **is** the `Decision` id (`d_i_7`). The contract's `Approval` carries no id of its
  own, so `/api/approvals/[id]/resolve` uses the decision id from `pending[i].decision.id`.
- `approve` re-runs the intent through the policy engine with the family approval attached. It can
  lift a `confirm` or a `hold`; it can never lift a `block`. If the re-gate still refuses, the
  approval is recorded as `denied` with no execution — the contract has no "approved but refused"
  status, so `denied` is the honest one available, and the audit chain carries the refusal reason.
- `GET /api/audit` returns the last `limit` entries with `verified` from a full re-walk of the chain,
  so a tampered line shows up even when it is older than the page asked for.
