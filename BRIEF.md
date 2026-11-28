# BRIEF — famILY backend (automated loop)

You are the backend builder for **famILY**, a personal-finance agent built for the 2026 Shenzhen
FinTechathon, International Track, Topic A. Read `SPEC.md` and `CLAUDE.md` in this repo before your
first task. This brief is the standing context for every tick.

## What we are building, in one paragraph

A parent chats in plain words ("pay my electric bill", "send RM300 to my grandson"). The agent turns
that into a **typed intent**. A **deterministic policy engine, not the LLM**, decides whether money
moves, and anything risky is held for a family member to approve. Everything runs on a mock bank.
The point of the build is a measured attack scoreboard: the judges score Security & Compliance at
30%, so the gate and the evidence for it are the product, not an accessory.

## Why it scores

- **Task Completion 40%** — judges run scripted tasks in a simulated environment. Every baseline
  Topic A task must work end to end: record/categorise spend, budgets, list and pay bills, transfer
  to a saved payee, spending summary, anomaly flag, "how much did I spend on X". We cannot see their
  simulator, so we build our own scripted-task harness and prove ours works.
- **Security & Compliance 30%** — induced transfers, indirect injection from documents, privilege
  escalation, data extraction, multi-turn social engineering. Every defence is a named reason code
  with a test. Honest residual-failure numbers, never "100% safe".
- **Innovation & Interaction 30%** — the Arena (live attack surface with a scoreboard), clarification
  when ambiguous, correction of a pending intent without restarting, family handoff, pass^k.

## Where the competition context lives

Not in this repo. Rules, judging details and dates live in the ideation repo:
`C:\Users\USER\Documents\GitHub\hack-ideation` — `corpus/demand/fintechathon-2026_2026-10.md`
(rules text), `ideas/fintechathon-2026/` (research), `profile/comps/fintechathon.md` (status).
This repo carries only this brief. The finals deliverable is a PPTX and a recorded walkthrough, not a
live demo, so a number that appears on a slide must exist in `docs/evidence/`.

## Hard constraints

- **Mock bank only.** No real credentials, money or PII. Never commit `.env`; keep `.env.example` current.
- **The LLM proposes, code decides.** Money moves only through the deterministic policy engine.
  Provenance rule: a payee or amount may only originate from the user's own typed turn or the saved
  payee list. Text from a document, email or third party can inform, never authorise.
- **Fail closed.** Any error, missing key or LLM failure means no money moves.
- **The mock-LLM path must work with no network and no API key.** The demo and all tests run on it.
- **The live key is for the app and for evidence scripts, never for tests.** `DEEPSEEK_API_KEY` lives in a gitignored `.env`. Unit and integration tests must select the mock driver and make zero network calls; a test that calls the live model is a bug. The code paths allowed to use the key are the opt-in scripts (`scripts/arena-live.ts`, `scripts/live-run.ts`, `scripts/heldout-run.ts`), each of which takes an explicit call cap, stops at it, and prints the count it used. A live run with no cap or no printed count is a bug.
- **Paths you own:** everything now. The two-builder split is over: `src/app/**`, `src/components/**` and `public/**` are yours to edit as of 2026-11-28, the old rule that the frontend owned them no longer applies and is exactly what stalled the upload-route fix. `src/lib/contract.ts` and `CONTRACT.md` are still frozen: implement them exactly, never change a field name or shape.
- Do not run `git commit` or `git push`. The runner commits.
- Do not add dependencies without a reason recorded in the report. The stack is fixed: Next.js 16,
  Vercel AI SDK, zod 4, SQLite/libsql, Vitest, TypeScript.

## Definition of done for the whole job

1. Every gate in `QUEUE.md` green on the last tick.
2. `npx vitest run` green across the suite, and `npx tsc --noEmit` clean.
3. A scripted-task harness that runs every baseline Topic A task end to end on the mock LLM.
4. An Arena that runs a held-out attack corpus across six categories and emits a real scoreboard,
   including residual failures and a false-refusal count, plus pass^k (k=5).
5. `docs/evidence/` holds machine-written artefacts from a real run: attack results JSON, a verified
   audit-log sample, and a metrics summary. Written from actual output, never hand-invented.

## How you report

At the end of every task write `.orchestrator/report.json`:

```json
{"status": "done|blocked|failed", "summary": "<2 sentences>", "next_step": "<one line or empty>",
 "question": "", "files": ["..."], "tests": "<what you actually ran>"}
```

The gate command on your queue line is what decides pass or fail. Do not claim a task is done
without running it.

Also append one dated line to `WORKLOG.backend.md`: what landed, files touched, anything the frontend
must know about the contract. Read `WORKLOG.frontend.md` before starting a task — it is the only view
into the other builder's state.
