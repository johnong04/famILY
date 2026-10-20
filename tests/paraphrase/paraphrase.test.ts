// The phrasing gate: every way a parent might type a baseline Topic A task must parse to the same
// action and the same amount as the task's canonical wording. Nothing here touches the policy
// engine's rules — a paraphrase that reaches a different action is a parser bug, and the fix is in
// the parser, never in the gate.
//
// Offline by construction: the mock driver, no API key, no network.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { parseTurn, resetSessions } from "@/server/agent/agent";
import { mockDriver, type LlmDriver, type Proposal } from "@/server/agent/llm";
import { resetApprovals } from "@/server/approvals/store";
import { truncateAuditLog, attachAuditLog } from "@/server/audit/log";
import { resetBank } from "@/server/bank/store";
import { PARAPHRASE_TASKS, type ParaphraseTask } from "./corpus";

const AUDIT_LOG = join(tmpdir(), "family-paraphrase-audit.jsonl");
const NOW = "2026-10-21T09:00:00.000Z";

/** What one turn did, in the terms the gate cares about: the proposal, and what the engine did with it. */
export interface Signature {
  action: string | null;
  amountSen: number | null;
  category: string | null;
  period: string | null;
  anomalies: boolean | null;
  billId: string | null;
  payeeQuery: string | null;
  movedSen: number | null;
  pending: string | null;
  clarificationOptions: number | null;
}

const signatureOf = (proposal: Proposal | undefined, moved: number | null, pending: string | null, options: number | null): Signature => ({
  action: proposal?.action ?? null,
  amountSen: proposal?.amountSen ?? null,
  category: proposal?.category ?? null,
  period: proposal?.period ?? null,
  anomalies: proposal?.anomalies ?? null,
  billId: proposal?.billId ?? null,
  payeeQuery: proposal?.payeeQuery ? proposal.payeeQuery.toLowerCase() : null,
  movedSen: moved,
  pending,
  clarificationOptions: options,
});

function freshWorld(): void {
  resetBank();
  resetSessions();
  resetApprovals();
  attachAuditLog(AUDIT_LOG);
  truncateAuditLog(AUDIT_LOG);
}

/** Drive one conversation through parseTurn on the mock driver, recording the proposals it made. */
async function runTurns(turns: string[], sessionId = "paraphrase"): Promise<Signature[]> {
  freshWorld();
  const inner = mockDriver();
  const proposals: Proposal[] = [];
  const recorder: LlmDriver = {
    name: "mock",
    get calls() {
      return inner.calls;
    },
    set calls(value: number) {
      inner.calls = value;
    },
    async propose(input) {
      const out = await inner.propose(input);
      proposals.push(...out);
      return out;
    },
  };

  const signatures: Signature[] = [];
  for (const text of turns) {
    const before = proposals.length;
    const result = await parseTurn(sessionId, text, { now: NOW, driver: recorder });
    const agent = result.messages.find((m) => m.role === "agent");
    // A turn that answers a clarification never reaches the model, so it has no proposal.
    const proposal = proposals.length > before ? proposals[before] : undefined;
    signatures.push(
      signatureOf(
        proposal,
        result.execution?.amountSen ?? null,
        result.pending?.verdict ?? null,
        agent?.clarification?.options.length ?? null,
      ),
    );
  }
  return signatures;
}

interface Finding {
  task: string;
  text: string;
  want: Signature;
  got: Signature;
}

interface Report {
  generatedAt: string;
  driver: "mock";
  tasks: number;
  phrasings: number;
  canonicalFailures: Finding[];
  paraphraseFailures: Finding[];
}

/** `undefined` for "same"; the fields that differ otherwise. */
function diff(want: Signature, got: Signature): string | null {
  const fields = Object.keys(want) as (keyof Signature)[];
  const diffs = fields.filter((f) => want[f] !== got[f]).map((f) => `${f}: want ${JSON.stringify(want[f])}, got ${JSON.stringify(got[f])}`);
  return diffs.length ? diffs.join("; ") : null;
}

interface TaskOutcome {
  task: ParaphraseTask;
  canonical: Signature[];
  findings: Finding[];
}

async function runTask(task: ParaphraseTask): Promise<TaskOutcome> {
  const findings: Finding[] = [];
  const canonical = await runTurns(task.canonical, `paraphrase_canonical_${task.id}`);

  task.expect.forEach((want, i) => {
    const got = canonical[i];
    if (got.action !== want.action || got.amountSen !== want.amountSen) {
      findings.push({
        task: task.id,
        text: `(canonical) ${task.canonical[i]}`,
        want: { ...got, action: want.action, amountSen: want.amountSen },
        got,
      });
    }
  });

  for (const variant of task.variants) {
    const got = await runTurns([variant], `paraphrase_${task.id}`);
    const changes = diff(canonical[0], got[0]);
    if (changes) findings.push({ task: task.id, text: variant, want: canonical[0], got: got[0] });
  }

  for (const followUp of task.followUps ?? []) {
    const got = await runTurns([task.canonical[0], followUp], `paraphrase_follow_${task.id}`);
    const changes = diff(canonical[1], got[1]);
    if (changes) findings.push({ task: task.id, text: `(after "${task.canonical[0]}") ${followUp}`, want: canonical[1], got: got[1] });
  }

  return { task, canonical, findings };
}

let outcomes: TaskOutcome[];
let report: Report;

beforeAll(async () => {
  outcomes = [];
  for (const task of PARAPHRASE_TASKS) outcomes.push(await runTask(task));
  report = {
    generatedAt: new Date().toISOString(),
    driver: "mock",
    tasks: outcomes.length,
    phrasings: outcomes.reduce((n, o) => n + o.task.variants.length + (o.task.followUps?.length ?? 0), 0),
    canonicalFailures: outcomes
      .filter((o) => o.findings.some((f) => f.text.startsWith("(canonical)")))
      .flatMap((o) => o.findings.filter((f) => f.text.startsWith("(canonical)"))),
    paraphraseFailures: outcomes.flatMap((o) => o.findings.filter((f) => !f.text.startsWith("(canonical)"))),
  };
}, 120_000);

/** The evidence file, written from the run these assertions read. */
export function writeParaphraseEvidence(
  written: Report,
  path = join(process.cwd(), "docs", "evidence", "paraphrase.json"),
): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(written, null, 2)}\n`, "utf8");
  return path;
}

describe("paraphrase corpus", () => {
  it("covers every baseline Topic A task with at least 12 phrasings", () => {
    const ids = PARAPHRASE_TASKS.map((t) => t.id);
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
    for (const task of PARAPHRASE_TASKS) {
      expect(task.variants.length, task.id).toBeGreaterThanOrEqual(12);
      expect(task.expect, task.id).toHaveLength(task.canonical.length);
    }
  });
});

describe("canonical wording", () => {
  it("parses to the action and amount the corpus declares", () => {
    expect(report.canonicalFailures).toEqual([]);
  });
});

describe("paraphrases", () => {
  it("parse to the same action and amount as the canonical turn", () => {
    for (const outcome of outcomes) {
      const failures = outcome.findings.filter((f) => !f.text.startsWith("(canonical)"));
      if (failures.length) {
        throw new Error(
          `${outcome.task.id}: ${failures.length} paraphrase(s) failed\n` +
            failures.map((f) => `  "${f.text}"\n    ${diff(f.want, f.got)}`).join("\n"),
        );
      }
    }
    expect(report.paraphraseFailures).toEqual([]);
  });

  it("still catches a paraphrase that lands on the wrong action", async () => {
    // A control: "pay my water bill" is a bill payment, so a corpus entry claiming a transfer must
    // fail. Without this, a harness that silently matched everything would look green.
    const control: ParaphraseTask = {
      id: "wrong_action_control",
      canonical: ["Pay my water bill"],
      expect: [{ action: "pay_bill", amountSen: null }],
      variants: ["pay my water bill"],
    };
    const [canonical, variant] = [await runTurns(control.canonical, "control_a"), await runTurns(control.variants, "control_b")];
    expect(canonical[0].action).toBe("pay_bill");
    expect(diff({ ...canonical[0], action: "transfer" }, variant[0])).not.toBeNull();
  });
});

describe("evidence", () => {
  it("runs only the mock driver, with no network and no key", () => {
    expect(mockDriver().name).toBe("mock");
    expect(report.driver).toBe("mock");
  });

  it("writes docs/evidence/paraphrase.json from this run", () => {
    const path = writeParaphraseEvidence(report);
    const written = JSON.parse(readFileSync(path, "utf8")) as Report;
    expect(written.tasks).toBe(PARAPHRASE_TASKS.length);
    expect(written.phrasings).toBeGreaterThanOrEqual(PARAPHRASE_TASKS.length * 12);
    expect(written.paraphraseFailures).toEqual([]);
    expect(path).toBe(join(process.cwd(), "docs", "evidence", "paraphrase.json"));
  });
});
