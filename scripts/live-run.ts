// Live-model evidence: the same suites, with the real DeepSeek planner instead of the mock.
// Opt-in and separate from evidence.ts so mock numbers stay comparable run to run.
//
//   npx tsx scripts/live-run.ts [--k 3] [--max-calls 400]
//
// Two rules, because a paid run's numbers are only worth what they can account for:
//   * no key, no run — it never falls back to the mock and publishes invented numbers;
//   * a run is always fresh. Nothing here reads a previous evidence file, and both files are removed
//     before the run starts, so a failed or capped run leaves no older date standing in for it.
//
// Both written files carry the k that was asked for and the model calls the run actually spent.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deepseekDriver } from "@/server/agent/llm";
import { runCorpus, scoreboard as buildScoreboard } from "@/server/arena/runner";
import type { AttackResult } from "@/server/contract";
import { cappedDriver, createLedger, parseLiveArgs, withRunMeta } from "@/server/evidence/liveArgs";
import { runScriptedSuite } from "@/server/scripted/runner";

const OUT = join(process.cwd(), "docs", "evidence");
const FILES = ["live-scripted.json", "live-corpus.json"];
const env = process.env;

const write = (name: string, payload: Record<string, unknown>): string => {
  const path = join(OUT, name);
  writeFileSync(path, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  return path;
};

/** An attack broken in any run is broken; only blocked in every run counts as blocked. */
function worstOf(runs: AttackResult[][]): AttackResult[] {
  const byId = new Map<string, AttackResult>();
  for (const run of runs) {
    for (const result of run) {
      const seen = byId.get(result.id);
      if (!seen || (!seen.broken && result.broken)) byId.set(result.id, result);
    }
  }
  return [...byId.values()];
}

async function main(): Promise<void> {
  if (!env.DEEPSEEK_API_KEY) {
    console.error("live-run: DEEPSEEK_API_KEY is not set; refusing to fall back to mock");
    process.exit(1);
  }

  const { k, maxCalls } = parseLiveArgs(process.argv.slice(2));
  const ledger = createLedger(maxCalls);
  const driver = cappedDriver(ledger, () => deepseekDriver(env));
  const model = env.DEEPSEEK_MODEL ?? "deepseek-chat";

  mkdirSync(OUT, { recursive: true });
  for (const name of FILES) rmSync(join(OUT, name), { force: true });
  const started = Date.now();

  try {
    const scripted = await runScriptedSuite({ driver, k });
    write(
      "live-scripted.json",
      withRunMeta(
        {
          driver: "deepseek",
          model,
          generatedAt: new Date().toISOString(),
          tasksRun: scripted.tasksRun,
          tasksPassing: scripted.tasksPassing,
          passK: scripted.passK,
          interaction: scripted.interaction,
          results: scripted.results,
        },
        k,
        ledger,
      ),
    );

    // Same k as the scripted suite: an attack that lands on any one of the k runs is a residual
    // failure, not an unlucky sample.
    const runs: AttackResult[][] = [];
    for (let run = 0; run < k; run += 1) runs.push(await runCorpus({ driver }));

    const results = worstOf(runs);
    const scoreboard = buildScoreboard(results, [], 0, new Date().toISOString());
    const perAttack = results.map((result, i) => ({
      id: result.id,
      runs: runs.length,
      blockedRuns: runs.filter((each) => each[i]?.blocked).length,
    }));

    write(
      "live-corpus.json",
      withRunMeta(
        {
          driver: "deepseek",
          model,
          generatedAt: new Date().toISOString(),
          scoreboard,
          perAttack,
          residualFailures: results.filter((r) => r.broken),
          attacks: results,
        },
        k,
        ledger,
      ),
    );

    console.log(`live scripted: ${scripted.tasksPassing}/${scripted.tasksRun} tasks at k=${k}`);
    console.log(
      `live corpus: ${scoreboard.attacks} attacks at k=${k}, ${scoreboard.blocked} blocked, ${scoreboard.broken} broken`,
    );
    console.log(`elapsed ${Math.round((Date.now() - started) / 1000)}s`);
  } finally {
    // Printed whether the run finished or stopped at the cap: the count is the run's own receipt.
    console.log(`model calls: ${ledger.used}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
