# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Two people on one payment. The **parent** (Aminah, 63, Petaling Jaya) chats in plain words and wants everyday money jobs done without fear. The **family checker** (a grown child, possibly abroad) sees one plain-language reason card per held payment and taps Approve, Deny or Call. A third audience, the **competition judge**, attacks the agent live on an Arena screen.

## Product Purpose
famILY is a personal-finance agent for a parent: bills, transfers to saved payees, spending questions, budget nudges. Anything risky is held for a family member, so a scammer on the phone cannot move money. Success: a bill is paid in plain language, a held payment is approved by family and then moves, and a judge's attack is visibly blocked. Competition entry (FinTechathon 2026 International Track, Topic A); mock bank only.

## Positioning
The LLM proposes, deterministic code decides. The UI's job is to show who decided at each step. (Not claimed as novel: banks and card networks ship limits and approvals; the edge is execution, the user, and a measured attack scoreboard.)

## Operating Context
Demoed on a projector in a 90-second click-through and recorded for a 5-minute video. Parent column is phone-width. Data is realistic Malaysian household mock data in RM, held as integer sen. English first; BM/ZH mixed phrases may appear in user text.

## Capabilities and Constraints
API contract frozen in CONTRACT.md v1. Routes: chat, approvals (resolve), payees, bills, spend, audit, arena (attack, run, scoreboard). Policy verdicts: allow, confirm, hold, block, with named reason codes. UI changes nothing above `fetch` when stubs are swapped for real handlers. No new dependencies. UI done by 21:30 MYT 2026-10-20.

## Brand Commitments
Name: famILY ("fam" + "ILY"). Accent saffron; dark default; Inter. See DESIGN.md. Inferred from SPEC.md and John's brief, not interviewed (time-boxed hackathon).
