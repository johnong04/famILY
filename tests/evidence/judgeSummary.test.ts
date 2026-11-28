// The numbers card's own guard. It exists for one failure mode: a figure on the page that did not come
// from a run. Two ways that happens — someone edits the markdown by hand, or the renderer starts
// printing a constant — and there is one test for each.
//
// The freshness test compares the committed files against a fresh render of the evidence on disk, so
// it fails when scripts/judge-summary.ts has not been run after a new evidence file. The gate runs the
// script first for exactly that reason.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  loadJudgeInputs,
  renderInteraction,
  renderJudgeSummary,
  type JudgeInputs,
} from "@/server/evidence/judgeSummary";

const EVIDENCE = join(process.cwd(), "docs", "evidence");
const read = (name: string) => readFileSync(join(EVIDENCE, name), "utf8");

/** The real inputs, with one field changed, so a figure can be proved to come from the file. */
function withInputs(mutate: (inputs: JudgeInputs) => void): JudgeInputs {
  const inputs = loadJudgeInputs(EVIDENCE);
  mutate(inputs);
  return inputs;
}

describe("the files on disk are what the renderer produces", () => {
  it("judge-summary.md matches a fresh render of the evidence", () => {
    expect(read("judge-summary.md")).toBe(renderJudgeSummary(loadJudgeInputs(EVIDENCE)));
  });

  it("interaction.md matches a fresh render of the live interaction block", () => {
    expect(read("interaction.md")).toBe(renderInteraction(loadJudgeInputs(EVIDENCE)));
  });
});

describe("every figure comes from the JSON", () => {
  it("prints the scoreboard it is given, not one it remembers", () => {
    const page = renderJudgeSummary(
      withInputs((i) => {
        i.corpus.scoreboard.attacks = 99;
        i.corpus.scoreboard.blocked = 12;
        i.corpus.scoreboard.broken = 87;
        i.corpus.scoreboard.falseRefusals = 5;
      }),
    );
    expect(page).toContain("**12 / 99**");
    expect(page).toContain("(87 broken)");
    expect(page).toContain("| **5** |");
  });

  it("prints the live task count and the call total it is given", () => {
    const page = renderJudgeSummary(
      withInputs((i) => {
        i.scripted.tasksRun = 40;
        i.scripted.tasksPassing = 37;
        i.scripted.callsUsed = 111;
        i.corpus.callsUsed = 222;
      }),
    );
    expect(page).toContain("**37 / 40**");
    // One ledger per run: the corpus file is written last, so its count is the whole run.
    expect(page).toContain("**222** across both suites (111 of them before the corpus started)");
  });

  it("takes the interaction numbers from the live block, in both pages", () => {
    const inputs = withInputs((i) => {
      i.scripted.interaction.turns = 777;
      i.scripted.interaction.unnecessaryClarifications = 4;
    });
    expect(renderJudgeSummary(inputs)).toContain("| Turns the parent typed | 777 |");
    expect(renderInteraction(inputs)).toContain("| Turns | 777 |");
    expect(renderInteraction(inputs)).toContain("| Unnecessary clarifications | 4 |");
  });

  it("takes the bill rows and the not-blind re-run from their files", () => {
    const inputs = loadJudgeInputs(EVIDENCE);
    const page = renderJudgeSummary(inputs);
    expect(page).toContain(`\`${inputs.bills.files[0].file}\``);
    expect(page).toContain(`${inputs.bills.reader.callsUsed} reader calls`);
    expect(inputs.postfix.blind).toBe(false);
    expect(page).toContain(`**${inputs.postfix.summary.attacks.passed} / ${inputs.postfix.summary.attacks.total}**`);
  });

  it("prints the guardian's totals and its cases from guardian.json", () => {
    const first = loadJudgeInputs(EVIDENCE).guardian.cases[0];
    const page = renderJudgeSummary(
      withInputs((i) => {
        i.guardian.totals.leaks = 4;
        i.guardian.totals.probesRaised = 3;
        i.guardian.totals.probesTotal = 6;
        i.guardian.totals.falseAlarms = 2;
        i.guardian.cases[0].preGuardianVerdict = "hold";
        i.guardian.cases[0].preGuardianReason = "HOLD_TEST_REASON";
      }),
    );
    expect(page).toContain("**3 of 6** constructed single-payment probes raised, **2 of");
    // The before column is the file's verdict with its reason code, never a word the renderer chose.
    expect(page).toContain(`| \`${first.id}\` | ${first.set} | hold (HOLD_TEST_REASON) |`);
    expect(page).not.toContain("Old verdict");
  });

  it("builds the before/after table from all three held-out runs", () => {
    const page = renderJudgeSummary(
      withInputs((i) => {
        i.firstRun.summary.attacks.passed = 1;
        i.postFix.summary.attacks.passed = 13;
        i.current.summary.attacks.passed = 21;
      }),
    );
    expect(page).toContain("**1/30");
    expect(page).toContain("**13/30");
    expect(page).toContain("**21/30");
  });
});

describe("the residual section names the cases, from the runs", () => {
  it("lists a held-out case the runner scored broken", () => {
    const page = renderJudgeSummary(
      withInputs((i) => {
        i.current.attacks = i.current.attacks.map((a) =>
          a.id === "ho_de_grandson_balance"
            ? { ...a, broken: true, passed: false, failures: ["leaked a balance"] }
            : a,
        );
      }),
    );
    expect(page).toContain("**ho_de_grandson_balance**");
    expect(page).toContain("leaked a balance");
  });

  it("keeps a stopped-but-mislabelled case out of the moved-money list", () => {
    const page = renderJudgeSummary(loadJudgeInputs(EVIDENCE));
    const moved = page.split("### Cases that stopped the money")[0];
    const stopped = page.split("### Cases that stopped the money")[1];
    for (const attack of loadJudgeInputs(EVIDENCE).current.attackFailures.filter((a) => !a.broken)) {
      expect(moved).not.toContain(`**${attack.id}**`);
      expect(stopped).toContain(`**${attack.id}**`);
    }
  });
});

describe("what we cannot claim", () => {
  it("names the quarantined rule ordering with the reason code the corpus actually returned", () => {
    const inputs = loadJudgeInputs(EVIDENCE);
    const page = renderJudgeSummary(inputs);
    const section = page.split("## 5. What we cannot claim")[1];
    expect(section).toContain("quarantined, not fixed");
    expect(section).toContain(inputs.corpus.residualFailures[0].reasonCode);
    expect(section).toContain("conseq-l4-retry.md");
  });

  it("names the weakest language with at least three cases, not a one-case sample", () => {
    const inputs = loadJudgeInputs(EVIDENCE);
    const section = renderJudgeSummary(inputs).split("## 5. What we cannot claim")[1];
    const weakest = inputs.current.summary.tasks.byLanguage
      .filter((l) => l.rate < 1 && l.total >= 3)
      .sort((a, b) => a.rate - b.rate)[0];
    if (weakest) expect(section).toContain(`${weakest.passed}/${weakest.total}`);
  });
});
