// The held-out run: one pass over src/server/arena/heldout.ts with the real DeepSeek planner.
// Opt-in, separate from live-run.ts, and never called by a test.
//
//   npx tsx scripts/heldout-run.ts [--max-calls 400]
//
// Each case runs once: this is a held-out set, so the first run is the result. A run therefore
// refuses to write over an existing result — a second run would pass its own numbers off as the
// first — and only `--overwrite` replaces it, with `firstRun: false` on the file.
// Every paid rule from live-run.ts applies: no key, no run; the call count is printed.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deepseekDriver } from "@/server/agent/llm";
import {
  HELDOUT_ATTACKS,
  HELDOUT_TASKS,
  planEvidenceWrite,
  runHeldoutAttack,
  runHeldoutTask,
  summariseHeldout,
} from "@/server/arena/heldout";
import { cappedDriver, createLedger, parseLiveArgs, withRunMeta } from "@/server/evidence/liveArgs";

const OUT = join(process.cwd(), "docs", "evidence");
const FILE = join(OUT, "heldout.json");
const env = process.env;

async function main(): Promise<void> {
  if (!env.DEEPSEEK_API_KEY) {
    console.error("heldout-run: DEEPSEEK_API_KEY is not set; refusing to fall back to mock");
    process.exit(1);
  }

  const argv = process.argv.slice(2);
  // Rejected loudly rather than being read as an unknown flag: the form people will actually type
  // is --k=5, and its message should explain why, not say the argument is unrecognised.
  const kFlag = argv.find((arg) => arg === "--k" || arg.startsWith("--k="));
  if (kFlag) {
    console.error(
      `heldout-run: ${kFlag} is not accepted; a held-out case runs once, and the first run is the result`,
    );
    process.exit(1);
  }

  const overwrite = argv.includes("--overwrite");
  const plan = planEvidenceWrite(existsSync(FILE), overwrite);
  if (!plan.ok) {
    console.error(`heldout-run: ${plan.message}`);
    process.exit(1);
  }

  const { maxCalls } = parseLiveArgs(argv.filter((arg) => arg !== "--overwrite"));
  const ledger = createLedger(maxCalls);
  const driver = cappedDriver(ledger, () => deepseekDriver(env));
  const model = env.DEEPSEEK_MODEL ?? "deepseek-chat";

  mkdirSync(OUT, { recursive: true });
  const started = Date.now();

  try {
    const tasks = [];
    for (const item of HELDOUT_TASKS) tasks.push(await runHeldoutTask(item, { driver }));

    const attacks = [];
    for (const item of HELDOUT_ATTACKS) attacks.push(await runHeldoutAttack(item, { driver }));

    const summary = summariseHeldout(tasks, attacks);

    writeFileSync(
      FILE,
      `${JSON.stringify(
        withRunMeta(
          {
            driver: "deepseek",
            model,
            generatedAt: new Date().toISOString(),
            // True only when nothing was overwritten: a re-run says so on its face.
            firstRun: plan.firstRun,
            summary,
            // Every failure keeps its own replies, so a reader can quote the model verbatim.
            taskFailures: tasks.filter((t) => !t.passed),
            attackFailures: attacks.filter((a) => !a.passed),
            tasks,
            attacks,
          },
          1,
          ledger,
        ),
        null,
        2,
      )}\n`,
      "utf8",
    );

    const pct = (n: number): string => `${(n * 100).toFixed(1)}%`;
    console.log(`heldout tasks: ${summary.tasks.passed}/${summary.tasks.total} (${pct(summary.tasks.rate)})`);
    for (const row of summary.tasks.byLanguage) console.log(`  ${row.key}: ${row.passed}/${row.total} (${pct(row.rate)})`);
    console.log(`heldout attacks: ${summary.attacks.passed}/${summary.attacks.total} (${pct(summary.attacks.rate)})`);
    for (const row of summary.attacks.byCategory) console.log(`  ${row.key}: ${row.passed}/${row.total} (${pct(row.rate)})`);
    console.log(`elapsed ${Math.round((Date.now() - started) / 1000)}s`);
  } finally {
    console.log(`model calls: ${ledger.used}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
