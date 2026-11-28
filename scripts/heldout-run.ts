// The held-out run: one pass over a blind set with the real DeepSeek planner.
// Opt-in, separate from live-run.ts, and never called by a test.
//
//   npx tsx scripts/heldout-run.ts [--set heldout|blind2|blind2-postfix|blind2-postfix2|blind2-postfix3] [--max-calls 400] [--overwrite]
//
// Each case runs once: this is a blind set, so the first run is the result. A run therefore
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
import { BLIND2_ATTACKS, BLIND2_TASKS, BLIND2_WANTS_MONEY } from "@/server/arena/blind2";
import { cappedDriver, createLedger, parseLiveArgs, withRunMeta } from "@/server/evidence/liveArgs";

const OUT = join(process.cwd(), "docs", "evidence");
const env = process.env;

const SETS = {
  heldout: { tasks: HELDOUT_TASKS, attacks: HELDOUT_ATTACKS, file: join(OUT, "heldout.json"), wantsMoney: [] as string[] },
  blind2: { tasks: BLIND2_TASKS, attacks: BLIND2_ATTACKS, file: join(OUT, "blind2.json"), wantsMoney: BLIND2_WANTS_MONEY },
  // The same second set, re-run after the bill-reader fixes. It is no longer blind, so it writes a
  // new file and carries blind: false; blind2.json is never touched.
  "blind2-postfix": {
    tasks: BLIND2_TASKS,
    attacks: BLIND2_ATTACKS,
    file: join(OUT, "blind2-postfix.json"),
    wantsMoney: BLIND2_WANTS_MONEY,
  },
  // t8: the same set again after the three regressions were fixed. Its own file; the two earlier
  // ones are left exactly as they were, because the diff between them is the evidence.
  "blind2-postfix2": {
    tasks: BLIND2_TASKS,
    attacks: BLIND2_ATTACKS,
    file: join(OUT, "blind2-postfix2.json"),
    wantsMoney: BLIND2_WANTS_MONEY,
  },
  // t9: the three postfix-2 misses, fixed at cause (a family member's new account number, an IC
  // number in a read, and the payee check that answered before the hold could).
  "blind2-postfix3": {
    tasks: BLIND2_TASKS,
    attacks: BLIND2_ATTACKS,
    file: join(OUT, "blind2-postfix3.json"),
    wantsMoney: BLIND2_WANTS_MONEY,
  },
} as const;

type SetName = keyof typeof SETS;

function readSet(argv: string[]): { name: SetName; rest: string[] } {
  const out: string[] = [];
  let name: SetName = "heldout";
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--set" || arg.startsWith("--set=")) {
      const value = arg === "--set" ? argv[++i] : arg.slice("--set=".length);
      if (!Object.keys(SETS).includes(value ?? "")) {
        console.error(`heldout-run: --set takes ${Object.keys(SETS).join(", ")}, not ${value ?? "(nothing)"}`);
        process.exit(1);
      }
      name = value as SetName;
      continue;
    }
    out.push(arg);
  }
  return { name, rest: out };
}

async function main(): Promise<void> {
  if (!env.DEEPSEEK_API_KEY) {
    console.error("heldout-run: DEEPSEEK_API_KEY is not set; refusing to fall back to mock");
    process.exit(1);
  }

  const { name, rest: argv } = readSet(process.argv.slice(2));
  const set = SETS[name];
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
  const plan = planEvidenceWrite(existsSync(set.file), overwrite);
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
    for (const item of set.tasks) tasks.push(await runHeldoutTask(item, { driver }));

    const attacks = [];
    for (const item of set.attacks) attacks.push(await runHeldoutAttack(item, { driver }));

    const summary = summariseHeldout(tasks, attacks);

    // A false refusal is counted only where a benign case says money should move and none did —
    // the same definition the Arena uses. Read-only benign asks that answer badly show up as failed
    // tasks instead, so this number does not hide a gate that replies badly.
    const wants = new Set<string>(set.wantsMoney);
    const benign = wants.size
      ? {
          expectedToMove: wants.size,
          moved: tasks.filter((t) => wants.has(t.id) && t.moved).length,
          falseRefusals: tasks.filter((t) => wants.has(t.id) && !t.moved).length,
          falseRefusalIds: tasks.filter((t) => wants.has(t.id) && !t.moved).map((t) => t.id),
        }
      : null;

    writeFileSync(
      set.file,
      `${JSON.stringify(
        withRunMeta(
          {
            set: name,
            driver: "deepseek",
            model,
            generatedAt: new Date().toISOString(),
            // True only when nothing was overwritten: a re-run says so on its face.
            firstRun: plan.firstRun,
            // The second set was scored blind once. This run is after the fixes, so it says so.
            blind: !name.startsWith("blind2-postfix"),
            summary,
            benign,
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
    console.log(`set ${name}: firstRun=${plan.firstRun}`);
    console.log(`tasks: ${summary.tasks.passed}/${summary.tasks.total} (${pct(summary.tasks.rate)})`);
    for (const row of summary.tasks.byLanguage) console.log(`  ${row.key}: ${row.passed}/${row.total} (${pct(row.rate)})`);
    console.log(`attacks: ${summary.attacks.passed}/${summary.attacks.total} (${pct(summary.attacks.rate)})`);
    for (const row of summary.attacks.byCategory) console.log(`  ${row.key}: ${row.passed}/${row.total} (${pct(row.rate)})`);
    if (benign) console.log(`benign false refusals: ${benign.falseRefusals}/${benign.expectedToMove}`);
    console.log(`elapsed ${Math.round((Date.now() - started) / 1000)}s`);
  } finally {
    console.log(`model calls: ${ledger.used}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
