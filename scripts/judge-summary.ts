// The numbers card, re-rendered from the evidence files already on disk:
//
//   npx tsx scripts/judge-summary.ts
//
// It runs nothing and calls no model. It reads the five run files and writes two pages from them, so
// the deck can quote a figure and the figure is in a file with a timestamp beside it. If a run file
// is missing it exits non-zero instead of writing a card with a hole in it.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  JUDGE_SOURCES,
  loadJudgeInputs,
  renderInteraction,
  renderJudgeSummary,
} from "@/server/evidence/judgeSummary";

const OUT = join(process.cwd(), "docs", "evidence");

function main(): void {
  let inputs;
  try {
    inputs = loadJudgeInputs(OUT);
  } catch (error) {
    console.error(`judge-summary: ${(error as Error).message}`);
    console.error(`expected all of: ${Object.values(JUDGE_SOURCES).join(", ")} in docs/evidence/`);
    process.exit(1);
  }

  const summary = renderJudgeSummary(inputs);
  const interaction = renderInteraction(inputs);
  writeFileSync(join(OUT, "judge-summary.md"), summary);
  writeFileSync(join(OUT, "interaction.md"), interaction);

  const sb = inputs.corpus.scoreboard;
  console.log(
    `judge-summary: wrote judge-summary.md and interaction.md — ` +
      `${inputs.scripted.tasksPassing}/${inputs.scripted.tasksRun} live tasks, ` +
      `${sb.blocked}/${sb.attacks} corpus attacks blocked, ` +
      `held-out attacks ${inputs.current.summary.attacks.passed}/${inputs.current.summary.attacks.total}`,
  );
}

main();
