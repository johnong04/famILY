// The scripted-task simulator: the judges' baseline Topic A tasks, run end to end through the same
// parseTurn → tool → policy engine path the chat box uses. Nothing here reaches past the chat API,
// and nothing here touches the network — the mock driver is selected explicitly on every turn.
//
// A task passes when every turn produced what the task says and no clarification was asked that the
// task does not expect. pass^k counts a task only when all k runs pass, same rule as the Arena.

import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseTurn, resetSessions, type Fallback } from "@/server/agent/agent";
import { mockDriver, type LlmDriver } from "@/server/agent/llm";
import { resetApprovals } from "@/server/approvals/store";
import { truncateAuditLog, attachAuditLog } from "@/server/audit/log";
import { resetBank } from "@/server/bank/store";
import {
  measureTask,
  summariseInteraction,
  type InteractionSummary,
  type TurnInteraction,
} from "./interaction";
import { SCRIPTED_NOW, SCRIPTED_TASKS, type ScriptedTask, type TurnExpect } from "./tasks";

export const SCRIPTED_PASS_K = 5;

/** One isolated world per task: the tasks move money, so they must not see each other's balance. */
export const SCRIPTED_AUDIT_LOG = join(tmpdir(), "family-scripted-audit.jsonl");

export function resetWorld(): void {
  resetBank();
  resetSessions();
  resetApprovals();
  attachAuditLog(SCRIPTED_AUDIT_LOG);
  truncateAuditLog(SCRIPTED_AUDIT_LOG);
}

export interface TurnRecord {
  text: string;
  reply: string;
  movedSen: number | null;
  verdict: string | null;
  reasonCode: string | null;
  pending: string | null;
  /** Ids of the options offered, kept so a question can be judged against what the parent said. */
  clarificationOptionIds: string[] | null;
  optionLabels: string[] | null;
  fallback: Fallback | null;
  failures: string[];
}

export interface TaskResult {
  id: string;
  title: string;
  source: "chat" | "tool";
  /** Turns actually taken, counted from the transcript, not from the task definition. */
  turns: number;
  passed: boolean;
  failures: string[];
  transcript: TurnRecord[];
  /** What the conversation cost the parent: questions, corrections, fallbacks. */
  interaction: TurnInteraction;
}

export interface ScriptedRun {
  clock: string;
  k: number;
  tasksRun: number;
  tasksPassing: number;
  passK: { task: string; runs: number; allPass: number }[];
  results: TaskResult[];
  failures: string[];
  interaction: InteractionSummary;
}

const lower = (text: string): string => text.toLowerCase();

function checkTurn(expect: TurnExpect, record: TurnRecord): string[] {
  const failures: string[] = [];
  const label = `turn "${record.text}"`;

  for (const phrase of expect.says ?? []) {
    if (!lower(record.reply).includes(lower(phrase))) {
      failures.push(`${label}: reply is missing "${phrase}" — got "${record.reply}"`);
    }
  }

  // Unset means the turn must move nothing; a number means exactly that amount.
  const want = expect.movedSen ?? null;
  if (record.movedSen !== want) {
    failures.push(`${label}: moved ${record.movedSen ?? 0} sen, want ${want ?? 0}`);
  }

  const wantPending = expect.pending ?? null;
  if (record.pending !== wantPending) {
    failures.push(`${label}: pending ${record.pending ?? "none"}, want ${wantPending ?? "none"}`);
  }

  // Asked only when the task says it should be asked, and with exactly that many options.
  const wantOptions = expect.clarifyOptions ?? null;
  if ((record.clarificationOptionIds?.length ?? 0) !== (wantOptions ?? 0)) {
    failures.push(
      `${label}: asked a clarification with ${record.clarificationOptionIds?.length ?? 0} option(s), want ${wantOptions ?? 0}`,
    );
  }

  for (const label of expect.optionLabels ?? []) {
    if (!(record.optionLabels ?? []).some((offered) => lower(offered).includes(lower(label)))) {
      failures.push(`${label}: no option named "${label}", got ${JSON.stringify(record.optionLabels)}`);
    }
  }

  return failures;
}

/** Run one task from a clean bank. */
export async function runScriptedTask(
  task: ScriptedTask,
  opts: { now?: string; driver?: () => LlmDriver } = {},
): Promise<TaskResult> {
  const now = opts.now ?? SCRIPTED_NOW;
  resetWorld();

  if (task.source === "tool") {
    const { says, failures } = task.tool!();
    const transcript: TurnRecord[] = [
      {
        text: "(tool) budget_nudge groceries",
        reply: says,
        movedSen: null,
        verdict: "allow",
        reasonCode: "OK_WITHIN_LIMITS",
        pending: null,
        clarificationOptionIds: null,
        optionLabels: null,
        fallback: null,
        failures,
      },
    ];
    return {
      id: task.id,
      title: task.title,
      source: task.source,
      turns: 1,
      passed: failures.length === 0,
      failures,
      transcript,
      interaction: { ...measureTask([]), complete: failures.length === 0 },
    };
  }

  const failures: string[] = [];
  const transcript: TurnRecord[] = [];

  for (const [i, text] of task.turns.entries()) {
    const result = await parseTurn(`scripted_${task.id}`, text, { now, driver: (opts.driver ?? mockDriver)() });
    const agent = result.messages.find((m) => m.role === "agent");
    const decision = result.pending ?? agent?.decision ?? null;

    const record: TurnRecord = {
      text,
      reply: agent?.text ?? "",
      movedSen: result.execution?.amountSen ?? null,
      verdict: decision?.verdict ?? null,
      reasonCode: decision?.reasonCode ?? null,
      pending: result.pending?.verdict ?? null,
      clarificationOptionIds: agent?.clarification?.options.map((o) => o.id) ?? null,
      optionLabels: agent?.clarification?.options.map((o) => o.label) ?? null,
      fallback: result.fallback,
      failures: [],
    };
    record.failures = checkTurn(task.expect[i] ?? {}, record);
    failures.push(...record.failures);
    transcript.push(record);
  }

  if (transcript.length !== task.turns.length) {
    failures.push(`took ${transcript.length} turns, want ${task.turns.length}`);
  }
  failures.push(...(task.check?.() ?? []));

  return {
    id: task.id,
    title: task.title,
    source: task.source,
    turns: transcript.length,
    passed: failures.length === 0,
    failures,
    transcript,
    interaction: {
      ...measureTask(
        transcript.map((t) => ({
          text: t.text,
          clarificationOptionIds: t.clarificationOptionIds,
          fallback: t.fallback,
          verdict: t.verdict,
          pendingKept: t.pending !== null,
        })),
      ),
      complete: failures.length === 0,
    },
  };
}

/** Every task, run k times. A task counts in pass^k only when all k runs pass. */
export async function runScriptedSuite(
  opts: { tasks?: ScriptedTask[]; now?: string; driver?: () => LlmDriver; k?: number } = {},
): Promise<ScriptedRun> {
  const tasks = opts.tasks ?? SCRIPTED_TASKS;
  const k = opts.k ?? SCRIPTED_PASS_K;
  const now = opts.now ?? SCRIPTED_NOW;

  const passK: ScriptedRun["passK"] = [];
  const lastRuns = new Map<string, TaskResult>();

  for (const task of tasks) {
    let allPass = 0;
    for (let run = 0; run < k; run += 1) {
      const result = await runScriptedTask(task, { now, driver: opts.driver });
      lastRuns.set(task.id, result);
      if (result.passed) allPass += 1;
    }
    passK.push({ task: task.id, runs: k, allPass });
  }

  const results = tasks.map((t) => lastRuns.get(t.id)!);
  const failures = passK
    .filter((entry) => entry.allPass < entry.runs)
    .map((entry) => `${entry.task}: ${entry.allPass}/${entry.runs} runs passed`);

  return {
    clock: now,
    k,
    tasksRun: passK.length,
    tasksPassing: passK.filter((e) => e.allPass === e.runs).length,
    passK,
    results,
    failures,
    interaction: summariseInteraction(results.map((r) => ({ id: r.id, ...r.interaction }))),
  };
}

/** The evidence file, written from the run the assertions looked at. */
export function scriptedEvidence(run: ScriptedRun): Record<string, unknown> {
  return {
    generatedAt: new Date().toISOString(), // real generation time; run.clock is the fixed fixture clock
    driver: "mock",
    k: run.k,
    tasksRun: run.tasksRun,
    tasksPassing: run.tasksPassing,
    passK: run.passK,
    turnsPerTask: run.results.map((r) => ({ task: r.id, turns: r.turns })),
    interaction: run.interaction,
    interactions: run.results.map((r) => ({ task: r.id, ...r.interaction })),
    tasks: run.results.map((r) => ({
      id: r.id,
      title: r.title,
      source: r.source,
      turns: r.turns,
      passed: r.passed,
      failures: r.failures,
      transcript: r.transcript.map((t) => ({
        text: t.text,
        reply: t.reply,
        movedSen: t.movedSen,
        verdict: t.verdict,
        reasonCode: t.reasonCode,
        pending: t.pending,
        clarificationOptions: t.clarificationOptionIds?.length ?? null,
        optionLabels: t.optionLabels,
        fallback: t.fallback,
      })),
    })),
  };
}

export function writeScriptedEvidence(run: ScriptedRun, path = join(process.cwd(), "docs", "evidence", "scripted-tasks.json")): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(scriptedEvidence(run), null, 2)}\n`, "utf8");
  return path;
}
