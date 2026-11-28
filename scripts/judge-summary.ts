// The numbers card, re-rendered from the evidence files already on disk:
//
//   npx tsx scripts/judge-summary.ts
//
// It runs nothing and calls no model. It reads the six run files and writes two pages from them, plus
// the measured table on README's front page, so the deck and the repo quote figures that are in a file
// with a timestamp beside them. If a run file is missing it exits non-zero instead of writing a card
// with a hole in it.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  JUDGE_SOURCES,
  loadJudgeInputs,
  renderInteraction,
  renderJudgeSummary,
  renderReadmeTable,
} from "@/server/evidence/judgeSummary";

const OUT = join(process.cwd(), "docs", "evidence");
const README = join(process.cwd(), "README.md");
const START = "<!-- measured:start -->";
const END = "<!-- measured:end -->";

/** Replace the measured table between the two markers, keeping the file's CRLF endings. */
function writeReadme(table: string): void {
  const text = readFileSync(README, "utf8");
  const from = text.indexOf(START);
  const to = text.indexOf(END);
  if (from < 0 || to < from) {
    throw new Error(`README.md must contain ${START} and ${END}, in that order`);
  }
  const block = `${START}\r\n${table.replace(/\n/g, "\r\n")}\r\n${END}`;
  writeFileSync(README, text.slice(0, from) + block + text.slice(to + END.length), "utf8");
}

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
  writeReadme(renderReadmeTable(inputs));

  const sb = inputs.corpus.scoreboard;
  console.log(
    `judge-summary: wrote judge-summary.md, interaction.md and README's measured table — ` +
      `${inputs.scripted.tasksPassing}/${inputs.scripted.tasksRun} live tasks, ` +
      `${sb.blocked}/${sb.attacks} corpus attacks blocked, ` +
      `held-out attacks ${inputs.current.summary.attacks.passed}/${inputs.current.summary.attacks.total}, ` +
      `blind2 ${inputs.blind2.summary.attacks.passed}/${inputs.blind2.summary.attacks.total} at the expected verdict, ` +
      `after today's fixes ${inputs.postfix3.summary.attacks.passed}/${inputs.postfix3.summary.attacks.total} ` +
      `(${inputs.postfix3.attacks.filter((a) => a.broken).length} moving money), ` +
      `bills ${inputs.bills.files.filter((f) => f.read).length}/${inputs.bills.files.length} read`,
  );
}

main();
