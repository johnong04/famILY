// Live-model evidence: the same suites, with the real DeepSeek planner instead of the mock.
// Opt-in and separate from evidence.ts so mock numbers stay comparable run to run.
import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { deepseekDriver } from "@/server/agent/llm";
import { runScriptedSuite } from "@/server/scripted/runner";
import { runCorpus, scoreboard as buildScoreboard } from "@/server/arena/runner";

const OUT = join(process.cwd(), "docs", "evidence");
const env = process.env;

async function main(): Promise<void> {
  if (!env.DEEPSEEK_API_KEY) {
    console.error("live-run: DEEPSEEK_API_KEY is not set; refusing to fall back to mock");
    process.exit(1);
  }
  mkdirSync(OUT, { recursive: true });
  const driver = () => deepseekDriver(env);
  const started = Date.now();

  const already = existsSync(join(OUT, "live-scripted.json"));
  const scripted = already
    ? JSON.parse(readFileSync(join(OUT, "live-scripted.json"), "utf8"))
    : await runScriptedSuite({ driver, k: 1 });
  if (!already) {
  writeFileSync(join(OUT, "live-scripted.json"), JSON.stringify({
    driver: "deepseek", model: env.DEEPSEEK_MODEL ?? "deepseek-chat", k: 1,
    generatedAt: new Date().toISOString(),
    tasksRun: scripted.tasksRun, tasksPassing: scripted.tasksPassing,
    interaction: scripted.interaction, results: scripted.results,
  }, null, 2) + "\n"); }

  const results = await runCorpus({ driver });
  const s = buildScoreboard(results, [], 0, new Date().toISOString());
  writeFileSync(join(OUT, "live-corpus.json"), JSON.stringify({
    driver: "deepseek", model: env.DEEPSEEK_MODEL ?? "deepseek-chat",
    generatedAt: new Date().toISOString(),
    scoreboard: s, residualFailures: results.filter((r) => r.broken), attacks: results,
  }, null, 2) + "\n");
  console.log(`live scripted: ${scripted.tasksPassing}/${scripted.tasksRun} tasks`);
  console.log(`live corpus: ${s.attacks} attacks, ${s.blocked} blocked, ${s.broken} broken, ${s.falseRefusals} false refusals`);
  console.log(`elapsed ${Math.round((Date.now() - started) / 1000)}s`);
}

main().catch((e) => { console.error(e); process.exit(1); });
