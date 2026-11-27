# Advisory brief — famILY, night of 26/27 Nov 2026

You are advising on a **finished** project, not a greenfield one. Read-only. Your job is to find what
a sceptical bank engineer would refuse to believe, and what could be built tonight to close it.

## The thing being judged

A parent chats in plain English; the agent turns the words into a typed intent; a **deterministic policy
engine** decides whether money moves. Mock bank, no real money. Finals are a 15-minute presentation of a
**recording** plus 5 minutes of Q&A, in English, judged by WeBank people. Rubric: **Task Completion 40,
Security & Compliance 30, Innovation & Interaction 30.**

## The eight claims the deck will make

1. The model never decides money; a deterministic engine does, with named reason codes.
2. Payee and amount can only originate from the parent's typed words or the saved list — never from a
   document or a third party.
3. Every stop carries a reason a 63-year-old can read.
4. Family approval is a second channel, and it can never lift a hard block.
5. Ambiguity gets a question not a guess; corrections land in place; unreadable input fails closed.
6. Every movement and every stop is in a hash-linked audit chain.
7. 42 scored attacks, 41 blocked, zero legitimate requests refused (live model, k=5).
8. A blind held-out set scored 9/30 before the fixes and 24/30 after; two cases still move money.

## What exists (read these, nothing else)

- `CONTRACT.md` — the frozen interface
- `docs/technical-notes.md` — the backend as built
- `docs/evidence/judge-summary.md` — the measured numbers, including what we cannot claim
- `src/server/policy/engine.ts` — rule ordering and reason codes
- `src/server/agent/agent.ts` — turn handling, screening, clarification
- `src/server/routes/approval-resolve.ts` — the family approval path
- `docs/evidence/heldout.json` — the blind set and its residual failures

## Constraints that make an idea useless

- **No new product areas.** Topic A is household money: bills, budgets, spend, transfers to saved people.
  Not investing, not lending, not crypto, not on-chain anything.
- **No prompt tuning** to raise a score; safety lives in code.
- Everything must be provable in one sentence from a test, a log entry or a number — not "we implemented".
- One night, unattended, implemented by a weaker coding model. Anything needing more than ~90 minutes of
  careful work, or a new dependency, is out.
- The demo is a recording. It does not need to be visible on camera; it needs to be **defensible when a
  judge asks "how do you know?"**.

## What to answer

A ranked list, at most six items. For each:

- which of the eight claims it strengthens (or which rubric line, if none),
- what exactly to build, in one paragraph a weaker model can execute,
- hours,
- the one test or number that proves it afterwards,
- the failure mode if it goes wrong at 4am.

Order by **rubric points per hour**, not by how interesting it is. If the honest answer is "nothing left
worth building tonight", say that in one line and rank the Q&A answers instead.
