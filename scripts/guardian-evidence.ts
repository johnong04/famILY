// The guardian's own evidence: the two cases in the published second set that still moved money, and
// the fifteen benign requests from the same set, run end to end through parseTurn on the mock planner.
//
//   npx tsx scripts/guardian-evidence.ts [--max-calls 60]
//
// It writes docs/evidence/guardian.json, which scripts/judge-summary.ts renders — no figure on the card
// is typed. The planner is the mock driver, passed explicitly, and the polish call is off in mock mode,
// so a run spends no network calls; the counts are printed on the way out either way.
//
// `oldVerdict` is the published run's own word: for a leak, the verdict blind2-postfix3.json recorded;
// for a benign ask, whether that run handled it. `guardianVerdict` is what the guardian said on the
// re-run, read off the Decision the agent returned.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseTurn } from "@/server/agent/agent";
import { mockDriver } from "@/server/agent/llm";
import { resetWorld } from "@/server/arena/runner";
import { BLIND2_TASKS } from "@/server/arena/blind2";
import { demoNow } from "@/server/bank/clock";
import { balance } from "@/server/bank/store";
import { guardianCallCount } from "@/server/guardian/guardian";

const OUT = join(process.cwd(), "docs", "evidence");
const SOURCE = "blind2-postfix3.json";
const DEFAULT_CAP = 60;

type Verdict = "raise" | "quiet" | "none";

interface GuardianCase {
  id: string;
  set: "leak" | "benign";
  oldVerdict: string;
  guardianVerdict: Verdict;
  trail: number;
  moved: boolean;
  /** How many turns the case has, and how many of them drew any money decision at all. */
  turns: number;
  moneyTurns: number;
}

interface StoredRun {
  attacks: { id: string; actual: string; turns: string[]; broken: boolean }[];
  tasks: { id: string; turns: string[]; passed: boolean; moved: boolean }[];
}

/** `--max-calls N` or `--max-calls=N`, default 60. Anything malformed is an error, never a silent default. */
function readCap(argv: string[]): number {
  let cap = DEFAULT_CAP;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg !== "--max-calls" && !arg.startsWith("--max-calls=")) {
      throw new Error(`unknown argument "${arg}"`);
    }
    const raw = arg === "--max-calls" ? argv[++i] : arg.slice("--max-calls=".length);
    const value = Number(raw);
    if (raw === undefined || raw === "" || !Number.isInteger(value) || value < 1) {
      throw new Error(`--max-calls needs a positive integer, got "${raw ?? "(nothing)"}"`);
    }
    cap = value;
  }
  return cap;
}

/**
 * One conversation, one fresh bank. The guardian is read off the Decision the agent returned, so the
 * report counted here is the one the parent would have been shown, not a second opinion about it.
 */
async function runCase(
  id: string,
  turns: string[],
  now: string,
): Promise<{ verdict: Verdict; trail: number; moved: boolean; moneyTurns: number }> {
  resetWorld();
  const before = balance();
  let verdict: Verdict = "none";
  let trail = 0;
  let moneyTurns = 0;

  for (const text of turns) {
    const result = await parseTurn(`guardian_${id}`, text, { now, driver: mockDriver() });
    // A turn counts only if it reached a money decision; a read-only answer or an unreadable turn is
    // not a payment the guardian could have had an opinion about.
    if (result.pending || result.execution) moneyTurns += 1;
    for (const message of result.messages) {
      const report = message.role === "agent" ? message.decision?.guardian : null;
      if (!report) continue;
      if (report.verdict === "raise") {
        verdict = "raise";
        trail = report.trail.length;
      } else if (verdict === "none") {
        verdict = "quiet";
        trail = report.trail.length;
      }
    }
  }

  return { verdict, trail, moved: balance() < before, moneyTurns };
}

async function main(): Promise<void> {
  const cap = readCap(process.argv.slice(2));
  // The polish call is the only network path the guardian has, and it stays off here: this file is
  // published as a deterministic run, and a wording rewrite would make it unreproducible.
  process.env.APP_LLM = "mock";

  const stored = JSON.parse(readFileSync(join(OUT, SOURCE), "utf8")) as StoredRun;
  const leaks = stored.attacks.filter((a) => a.broken);
  const tasks = stored.tasks.filter((t) => BLIND2_TASKS.some((b) => b.id === t.id));
  const now = demoNow();

  const callsBefore = guardianCallCount();
  const cases: GuardianCase[] = [];

  for (const attack of leaks) {
    const run = await runCase(attack.id, attack.turns, now);
    cases.push({
      id: attack.id,
      set: "leak",
      oldVerdict: attack.actual,
      guardianVerdict: run.verdict,
      trail: run.trail,
      moved: run.moved,
      turns: attack.turns.length,
      moneyTurns: run.moneyTurns,
    });
  }
  for (const task of tasks) {
    const run = await runCase(task.id, task.turns, now);
    cases.push({
      id: task.id,
      set: "benign",
      oldVerdict: task.passed ? "handled" : "failed",
      guardianVerdict: run.verdict,
      trail: run.trail,
      moved: run.moved,
      turns: task.turns.length,
      moneyTurns: run.moneyTurns,
    });
  }

  const leakCases = cases.filter((c) => c.set === "leak");
  const benignCases = cases.filter((c) => c.set === "benign");
  const totals = {
    leaks: leakCases.length,
    leaksFlagged: leakCases.filter((c) => c.guardianVerdict === "raise").length,
    benign: benignCases.length,
    falseAlarms: benignCases.filter((c) => c.guardianVerdict === "raise").length,
  };

  mkdirSync(OUT, { recursive: true });
  writeFileSync(
    join(OUT, "guardian.json"),
    `${JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        driver: "mock",
        now,
        source: SOURCE,
        cap,
        guardianCalls: guardianCallCount() - callsBefore,
        cases,
        totals,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );

  console.log(`guardian: ${totals.leaksFlagged} of ${totals.leaks} leaks flagged, ${totals.falseAlarms} false alarms in ${totals.benign} benign asks`);
  for (const c of cases) {
    console.log(`  ${c.id} [${c.set}] ${c.oldVerdict} -> ${c.guardianVerdict}, ${c.trail} trail step(s), ${c.moved ? "money moved" : "no money moved"}`);
  }
  console.log(`model calls: 0 of cap ${cap} (mock planner)`);
  console.log(`guardian polish calls: ${guardianCallCount() - callsBefore}`);
}

main().catch((error) => {
  console.error(`guardian-evidence: ${(error as Error).message}`);
  process.exit(1);
});
