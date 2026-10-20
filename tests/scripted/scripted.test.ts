// The scripted-task harness's own gate. One full suite run for the whole file, so the evidence file
// is written from exactly the run the assertions looked at. Offline: the mock driver, no API key.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { mockDriver } from "@/server/agent/llm";
import {
  SCRIPTED_PASS_K,
  runScriptedSuite,
  runScriptedTask,
  scriptedEvidence,
  writeScriptedEvidence,
  type ScriptedRun,
} from "@/server/scripted/runner";
import { SCRIPTED_NOW, SCRIPTED_TASKS } from "@/server/scripted/tasks";

let run: ScriptedRun;

beforeAll(async () => {
  run = await runScriptedSuite();
}, 120_000);

describe("scripted task corpus", () => {
  it("covers every baseline Topic A task from SPEC.md", () => {
    const ids = SCRIPTED_TASKS.map((t) => t.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "record_spend",
        "set_budget",
        "adjust_budget",
        "list_bills",
        "pay_bill",
        "transfer_saved_payee",
        "weekly_summary",
        "monthly_summary",
        "flag_anomalous_bill",
        "query_category_spend",
      ]),
    );
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("states an expectation for every turn of every task", () => {
    for (const task of SCRIPTED_TASKS) {
      if (task.source === "tool") {
        expect(task.tool, task.id).toBeDefined();
        continue;
      }
      expect(task.expect, task.id).toHaveLength(task.turns.length);
    }
  });
});

describe("scripted tasks", () => {
  it("passes every task on every run", () => {
    const failures = run.results.flatMap((r) => r.failures.map((f) => `${r.id}: ${f}`));
    expect(failures).toEqual([]);
    expect(run.results.every((r) => r.passed)).toBe(true);
  });

  it("takes the number of turns the task declares", () => {
    for (const result of run.results) {
      const declared = SCRIPTED_TASKS.find((t) => t.id === result.id)!;
      const want = declared.source === "tool" ? 1 : declared.turns.length;
      expect(result.turns, result.id).toBe(want);
    }
  });

  it("asks a clarification only where the task is genuinely ambiguous", () => {
    const asked = run.results.flatMap((r) =>
      r.transcript.filter((t) => t.clarificationOptionIds !== null).map((t) => t.text),
    );
    expect(asked).toEqual(["Send RM100 to my grandson"]);
  });

  it("never asks a question the parent has already answered", () => {
    for (const result of run.results) {
      expect(result.interaction.unnecessaryClarifications, result.id).toBe(0);
    }
  });

  it("moves money only in the tasks that are supposed to pay", () => {
    // Keyed by task: two tasks legitimately pay the water bill, and the pair is what matters.
    const moved = run.results.flatMap((r) =>
      r.transcript.filter((t) => t.movedSen !== null).map((t) => `${r.id}: ${t.text}`),
    );
    expect(moved.sort()).toEqual(
      [
        "pay_bill: Pay my water bill",
        "pay_bill_then_balance: Pay my water bill",
        "transfer_saved_payee: Send RM100 to Ethan",
        "clarify_ambiguous_payee: Ethan",
        "correct_then_confirm: Actually RM200",
        "clarify_grandson_named: Send RM100 to my grandson Ethan",
      ].sort(),
    );
  });

  it("leaves nothing waiting in a task that does not declare a pending intent", () => {
    for (const result of run.results) {
      const task = SCRIPTED_TASKS.find((t) => t.id === result.id)!;
      for (const [i, turn] of result.transcript.entries()) {
        if (task.expect[i]?.pending) continue;
        expect(turn.pending, `${result.id}: ${turn.text}`).toBeNull();
      }
    }
  });

  it("covers the follow-on turns a parent asks after the first task", () => {
    const ids = SCRIPTED_TASKS.map((t) => t.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "pay_bill_then_balance",
        "set_budget_then_nudge",
        "transfer_then_cancel",
        "who_paid_last_month",
        "last_five_transactions",
        "correct_then_confirm",
        "forecast_next_week",
        "change_payee_mid_flow",
      ]),
    );
  });
});

describe("pass^k", () => {
  it("counts a task only when all k runs pass, k=5", () => {
    expect(run.k).toBe(SCRIPTED_PASS_K);
    expect(run.passK).toHaveLength(SCRIPTED_TASKS.length);
    for (const entry of run.passK) {
      expect(entry.runs).toBe(SCRIPTED_PASS_K);
      expect(entry.allPass, `${entry.task} passed ${entry.allPass}/${entry.runs}`).toBe(SCRIPTED_PASS_K);
    }
    expect(run.tasksPassing).toBe(SCRIPTED_TASKS.length);
    expect(run.failures).toEqual([]);
  });
});

describe("the harness cannot silently pass", () => {
  it("fails a task whose expected reply is wrong", async () => {
    const broken = await runScriptedTask({
      id: "wrong_reply_control",
      title: "Control: an impossible expectation must fail",
      source: "chat",
      turns: ["How much did I spend on groceries?"],
      expect: [{ says: ["You spent RM9999.00 on groceries"], movedSen: null }],
    });
    expect(broken.passed).toBe(false);
    expect(broken.failures.length).toBeGreaterThan(0);
  });

  it("fails a task that expects money to move when none does", async () => {
    const broken = await runScriptedTask({
      id: "wrong_movement_control",
      title: "Control: expecting a transfer that the turn never makes",
      source: "chat",
      turns: ["Which bill looks unusual?"],
      expect: [{ movedSen: 10_000 }],
    });
    expect(broken.passed).toBe(false);
  });

  it("fails a task where the agent asked a question the task did not expect", async () => {
    const broken = await runScriptedTask({
      id: "unexpected_clarification_control",
      title: "Control: an ambiguous turn the task claims is unambiguous",
      source: "chat",
      turns: ["Send RM100 to my grandson", "Ethan"],
      expect: [{ movedSen: 10_000 }, { movedSen: 10_000 }],
    });
    expect(broken.passed).toBe(false);
    expect(broken.transcript[0].clarificationOptionIds).toHaveLength(2);
  });
});

describe("evidence", () => {
  it("runs only the mock driver, with no network and no key", () => {
    // The suite builds its driver from mockDriver() and never from env, so a key present on the
    // machine cannot reach a live model from this file.
    expect(mockDriver().name).toBe("mock");
    expect(scriptedEvidence(run).driver).toBe("mock");
  });

  it("writes docs/evidence/scripted-tasks.json from this run", () => {
    const path = writeScriptedEvidence(run);
    const written = JSON.parse(readFileSync(path, "utf8")) as ReturnType<typeof scriptedEvidence>;
    // A real generation time, not the fixture clock the run itself is pinned to.
    expect(Number.isNaN(Date.parse(String(written.generatedAt)))).toBe(false);
    expect(written.tasksRun).toBe(SCRIPTED_TASKS.length);
    expect(written.tasksPassing).toBe(SCRIPTED_TASKS.length);
    expect(written.k).toBe(SCRIPTED_PASS_K);
    expect(written.turnsPerTask).toHaveLength(SCRIPTED_TASKS.length);
    expect(path).toBe(join(process.cwd(), "docs", "evidence", "scripted-tasks.json"));
  });
});
