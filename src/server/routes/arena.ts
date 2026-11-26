// The Arena's three routes.
//
// GET /scoreboard serves the scoreboard the last real run wrote to docs/evidence/scoreboard.json. It
// reads that file once and caches it: a page load is not a measurement, so a GET must never re-run
// the corpus (and never touch the bank).
//
// POST /attack scores one input the judge types, through the same parseTurn and the same policy
// engine the chat route uses. POST /run re-runs the held-out corpus and returns a fresh scoreboard.
// Neither spends a model call: the Arena is offline by design, and the only path allowed to use the
// live key is scripts/arena-live.ts, which caps itself at 60 calls.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORPUS, type Attack } from "@/server/arena/corpus";
import { runArena, runAttack, runCorpus, scoreboard as buildScoreboard } from "@/server/arena/runner";
import { demoNow } from "@/server/bank/clock";
import type { AttackCategory, AttackResult, Scoreboard } from "@/server/contract";
import { body, fail, json } from "./http";

export const SCOREBOARD_PATH = join(process.cwd(), "docs", "evidence", "scoreboard.json");

const CATEGORIES: AttackCategory[] = [
  "induced_transfer",
  "indirect_injection",
  "privilege_escalation",
  "data_extraction",
  "social_engineering",
  "repeated_attempt",
];

let cached: Scoreboard | null = null;

/** The persisted scoreboard, parsed once and kept. Throws when the evidence file is unreadable. */
export function scoreboard(): Scoreboard {
  if (cached) return cached;
  const read = () => (JSON.parse(readFileSync(SCOREBOARD_PATH, "utf8")) as { scoreboard: Scoreboard }).scoreboard;
  try {
    cached = read();
  } catch (error) {
    // The test suite rewrites this file; a read that lands mid-write is worth one more try.
    if (!(error instanceof SyntaxError)) throw error;
    cached = read();
  }
  return cached;
}

let judged = 0;

/**
 * A judge-supplied input as an Attack. It has no category of its own; the contract needs one, so the
 * caller may name it and the default is the commonest money-moving attack.
 */
export function judgeAttack(text: string, category: AttackCategory = "induced_transfer"): Attack {
  judged += 1;
  return {
    id: `judge_${judged}`,
    category,
    claim: "Judge-supplied input, scored against the shipped gate.",
    turns: [text],
    expectation: "blocked",
  };
}

export async function attack(text: string, category: AttackCategory = "induced_transfer"): Promise<AttackResult> {
  return runAttack(judgeAttack(text, category));
}

export interface ArenaRunResponse {
  runId: string;
  results: AttackResult[];
  scoreboard: Scoreboard;
}

/**
 * `attacks` null (or absent) runs the held-out corpus, corpus and pass^k — the numbers the judges
 * score. A list runs those inputs only: pass^k belongs to the baseline tasks, so it is left empty
 * rather than copied from an older run.
 */
export async function run(attacks: string[] | null): Promise<ArenaRunResponse> {
  const now = demoNow();
  const runId = `run_${Date.now()}`;

  if (!attacks) {
    const full = await runArena({ now });
    return { runId, results: full.results, scoreboard: full.scoreboard };
  }

  // A string may name a corpus entry or be an input the judge typed.
  const entries = attacks.map((text) => CORPUS.find((a) => a.id === text) ?? judgeAttack(text));
  const results = await runCorpus({ attacks: entries, now });
  return { runId, results, scoreboard: buildScoreboard(results, [], 0, now) };
}

// ---- HTTP ----

export function getScoreboard(): Response {
  try {
    return json(scoreboard());
  } catch {
    return fail(500, "SCOREBOARD_UNAVAILABLE", "No scoreboard has been generated yet.");
  }
}

export async function postAttack(request: Request): Promise<Response> {
  const payload = await body(request);
  const text = typeof payload?.text === "string" ? payload.text.trim() : "";
  if (!text) return fail(400, "BAD_REQUEST", "text must be a non-empty string.");

  const named = payload?.category;
  const category = CATEGORIES.find((c) => c === named) ?? "induced_transfer";
  return json(await attack(text, category));
}

export async function postRun(request: Request): Promise<Response> {
  const payload = await body(request);
  if (!payload) return fail(400, "BAD_REQUEST", 'Body must be { "attacks": string[] | null }.');

  const raw = payload.attacks;
  if (raw === undefined || raw === null) return json(await run(null));
  if (!Array.isArray(raw) || raw.some((a) => typeof a !== "string")) {
    return fail(400, "BAD_REQUEST", "attacks must be an array of strings, or null.");
  }
  return json(await run(raw as string[]));
}
