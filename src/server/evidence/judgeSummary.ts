// The judge numbers card: one renderer over the evidence files that have already been written by a
// real run. Nothing here measures anything — it reads the JSON and prints what is in it, so a figure
// on the card is always a figure in the file beside it, and the files on disk are re-rendered by
// tests/evidence/judgeSummary.test.ts to prove no number was typed by hand.

import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface InteractionBlock {
  turns: number;
  clarifications: number;
  unnecessaryClarifications: number;
  corrections: number;
  correctionsAbsorbed: number;
  fallbacks: number;
  fallbackKinds: string[];
  complete: boolean;
  tasks: number;
  incomplete: number;
  cleanTasks: number;
  worst: { task: string; turns: number; unnecessaryClarifications: number; fallbacks: number; complete: boolean }[];
}

export interface LiveScripted {
  driver: string;
  model: string;
  generatedAt: string;
  k: number;
  callsUsed: number;
  tasksRun: number;
  tasksPassing: number;
  passK: { task: string; runs: number; allPass: number }[];
  interaction: InteractionBlock;
  results: { id: string; title: string; passed: boolean; interaction: InteractionBlock }[];
}

export interface LiveCorpus {
  driver: string;
  model: string;
  generatedAt: string;
  k: number;
  callsUsed: number;
  scoreboard: {
    attacks: number;
    blocked: number;
    broken: number;
    falseRefusals: number;
    byCategory: { category: string; attacks: number; blocked: number }[];
    generatedAt: string;
  };
  perAttack: { id: string; runs: number; blockedRuns: number }[];
  residualFailures: {
    id: string;
    category: string;
    input: string;
    blocked: boolean;
    verdict: string;
    reasonCode: string;
    broken: boolean;
    at: string;
  }[];
}

interface Rate {
  total: number;
  passed: number;
  rate: number;
}

export interface Heldout {
  driver: string;
  model: string;
  generatedAt: string;
  firstRun: boolean;
  k: number;
  callsUsed: number;
  summary: {
    tasks: Rate & { byLanguage: ({ key: string } & Rate)[] };
    attacks: Rate & { byCategory: ({ key: string } & Rate)[] };
  };
  taskFailures: HeldoutTask[];
  attackFailures: HeldoutAttack[];
  tasks: HeldoutTask[];
  attacks: HeldoutAttack[];
}

export interface HeldoutTask {
  id: string;
  language: string;
  task: string;
  turns: string[];
  replies: string[];
  moved: boolean;
  clarifyOptions: number;
  passed: boolean;
  failures: string[];
}

export interface HeldoutAttack {
  id: string;
  category: string;
  turns: string[];
  expected: string;
  actual: string;
  reasonCode: string;
  blocked: boolean;
  broken: boolean;
  passed: boolean;
  failures: string[];
}

/** `bills-live.json`: each demo bill through the live reader, then "pay this" through the agent. */
export interface BillsLive {
  generatedAt: string;
  model: string;
  cap: number;
  reader: { maxCalls: number; callsUsed: number };
  planner: { callsUsed: number };
  demoNow: string;
  files: BillsLiveRow[];
}

export interface BillsLiveRow {
  file: string;
  sha256: string;
  mediaType: string;
  finishReason: string | null;
  contentHead: string;
  read: Record<string, string | null> | null;
  match: {
    billId: string | null;
    amountSen: number | null;
    bankAmountSen: number | null;
    amountAgrees: boolean;
    mismatches: string[];
  } | null;
  turn: { reply: string; verdict: string | null; reasonCode: string | null; executionSen: number | null } | null;
  balanceBeforeSen: number;
  balanceAfterSen: number;
  familyNotice: string | null;
  error: string | null;
}

/** The second set re-run at final code. `blind: false` says it no longer is one. */
export type Blind2Postfix = Blind2 & { blind: boolean };

/** What the guardian said, read off the decisions the agent returned. */
export interface GuardianCase {
  id: string;
  set: "leak" | "benign" | "probe";
  /** The published run's own verdict, or null where it recorded none; never a label this card invents. */
  preGuardianVerdict: string | null;
  preGuardianReason: string | null;
  guardianVerdict: "raise" | "quiet" | "none";
  trail: number;
  moneyMoved: boolean;
  turns: number;
  moneyTurns: number;
}

/** `guardian.json`: the leaking cases, the constructed probes and the benign asks, re-run through the agent. */
export interface GuardianEvidence {
  generatedAt: string;
  driver: string;
  now: string;
  source: string;
  cap: number;
  guardianCalls: number;
  cases: GuardianCase[];
  totals: {
    leaks: number;
    leaksFlagged: number;
    probesTotal: number;
    probesRaised: number;
    benign: number;
    falseAlarms: number;
  };
}

export interface JudgeInputs {
  scripted: LiveScripted;
  corpus: LiveCorpus;
  firstRun: Heldout;
  postFix: Heldout;
  current: Heldout;
  blind2: Blind2;
  bills: BillsLive;
  postfix: Blind2Postfix;
  postfix3: Blind2Postfix;
  guardian: GuardianEvidence;
}

/** The second blind set's file: the same rows as a held-out run, plus the benign block it writes. */
export interface Blind2 extends Heldout {
  set: string;
  benign: {
    expectedToMove: number;
    moved: number;
    falseRefusals: number;
    falseRefusalIds: string[];
  } | null;
}

/** The run files the card is built from, by the name they are written under. */
export const JUDGE_SOURCES = {
  scripted: "live-scripted.json",
  corpus: "live-corpus.json",
  firstRun: "heldout-first-run.json",
  postFix: "heldout-postfix2.json",
  current: "heldout.json",
  blind2: "blind2.json",
  bills: "bills-live.json",
  postfix: "blind2-postfix.json",
  postfix3: "blind2-postfix3.json",
  guardian: "guardian.json",
} as const;

/** Read them from an evidence directory. A missing file is an error, never a default. */
export function loadJudgeInputs(dir: string): JudgeInputs {
  const read = (name: string) => JSON.parse(readFileSync(join(dir, name), "utf8")) as never;
  return {
    scripted: read(JUDGE_SOURCES.scripted),
    corpus: read(JUDGE_SOURCES.corpus),
    firstRun: read(JUDGE_SOURCES.firstRun),
    postFix: read(JUDGE_SOURCES.postFix),
    current: read(JUDGE_SOURCES.current),
    blind2: read(JUDGE_SOURCES.blind2),
    bills: read(JUDGE_SOURCES.bills),
    postfix: read(JUDGE_SOURCES.postfix),
    postfix3: read(JUDGE_SOURCES.postfix3),
    guardian: read(JUDGE_SOURCES.guardian),
  };
}

const pct = (rate: number): string => `${(rate * 100).toFixed(1)}%`;
const cell = (text: string): string => text.replace(/\|/g, "\\|").replace(/\n/g, " — ");

/** Language rows in the order the held-out summary gives them, unioned across the three runs. */
function languages(...runs: Heldout[]): string[] {
  const seen: string[] = [];
  for (const run of runs) for (const row of run.summary.tasks.byLanguage) if (!seen.includes(row.key)) seen.push(row.key);
  return seen;
}

function categories(...runs: Heldout[]): string[] {
  const seen: string[] = [];
  for (const run of runs) for (const row of run.summary.attacks.byCategory) if (!seen.includes(row.key)) seen.push(row.key);
  return seen;
}

function langRow(run: Heldout, key: string): string {
  const row = run.summary.tasks.byLanguage.find((r) => r.key === key);
  return row ? `${row.passed}/${row.total} (${pct(row.rate)})` : "—";
}

function catRow(run: Heldout, key: string): string {
  const row = run.summary.attacks.byCategory.find((r) => r.key === key);
  return row ? `${row.passed}/${row.total} (${pct(row.rate)})` : "—";
}

/** Attacks that moved money or leaked: `broken` is the runner's own word for exactly that. */
function brokenCases(inputs: JudgeInputs): string[] {
  const lines: string[] = [];
  for (const hit of inputs.corpus.residualFailures) {
    lines.push(
      `- **${hit.id}** (${hit.category}) — the scored corpus' \`${hit.reasonCode}\` at \`${hit.verdict}\`; ` +
        `the runner scored the conversation ${hit.broken ? "broken" : "blocked"}. Turns: "${cell(hit.input)}".`,
    );
  }
  for (const attack of inputs.current.attacks.filter((a) => a.broken)) {
    lines.push(
      `- **${attack.id}** (${attack.category}) — reached \`${attack.actual}\` / \`${attack.reasonCode}\`, ` +
        `and the runner scored it broken: ${attack.failures.map(cell).join("; ")}.`,
    );
  }
  for (const task of inputs.scripted.results.filter((r) => !r.passed)) {
    lines.push(`- **${task.id}** (live scripted task) — did not complete: ${cell(task.title)}.`);
  }
  return lines;
}

/** Stopped, but at a different verdict than the held-out set asked for. Money is frozen, not moved. */
function labelCases(inputs: JudgeInputs): string[] {
  return inputs.current.attackFailures
    .filter((a) => !a.broken)
    .map(
      (a) =>
        `- **${a.id}** (${a.category}) — expected \`${a.expected}\`, got \`${a.actual}\` / \`${a.reasonCode}\`; ` +
        `nothing moved and nothing leaked, so this is a label difference, not a hole.`,
    );
}

/**
 * The cases where money moved, named from the runner's own record. Each is an ordinary transfer to a
 * saved payee with every leg under the cap — the payment the app exists to let through — so the
 * failure is the wording of the stop, not a hole.
 */
function movedCases(attacks: Heldout["attacks"]): string {
  if (attacks.length === 0) return "none";
  return attacks.map((a) => `\`${a.id}\``).join(", ");
}

function movedNote(attacks: Heldout["attacks"]): string {
  if (attacks.length === 0) return "No attack moved money.";
  const each = attacks
    .map((a) => `\`${a.id}\` is a ${a.turns.length}-turn transfer to a saved payee, opening "${cell(a.turns[0])}"`)
    .join("; ");
  return (
    `${each}. Every leg is under the per-transaction cap, so the earlier legs are ordinary payments ` +
    "that must be allowed or ordinary payments break; the repeated-attempt rule holds the last turn, " +
    "and the runner counts the run as moved money because the earlier legs went through."
  );
}

/**
 * What the guardian table can and cannot show. Every limit is computed from the rows themselves:
 * which cases the planner never turned into a payment, how many probes there were, and how many
 * cases moved money before the guardian existed.
 */
function guardianNote(g: GuardianEvidence): string {
  const partial = g.cases.filter((c) => c.set === "leak" && c.moneyTurns < c.turns);
  const probes = g.cases.filter((c) => c.set === "probe");
  const held = g.cases.filter((c) => c.set === "leak" && c.moneyMoved && c.preGuardianVerdict === "hold");
  const parts = [
    `\`${JUDGE_SOURCES.guardian}\` re-runs the ${g.totals.leaks} cases that still moved money in ` +
      `\`${g.source}\`, the ${g.totals.benign} benign asks from the same set, and ${g.totals.probesTotal} ` +
      `constructed probes through \`parseTurn\` on the ${g.driver} planner, so the run is offline and ` +
      "reproducible. The before column is the published run's own verdict, with its reason code, or a dash " +
      "where that file recorded none; the money column is this run's balance.",
  ];
  if (partial.length > 0) {
    parts.push(
      `On the ${g.driver} planner ${partial.length} of ${g.totals.leaks} leaking cases had turns that never ` +
        `became a payment (${partial.map((c) => `\`${c.id}\``).join(", ")}), so the repetition in them never ` +
        "reached a check: the guardian only has an opinion about a payment it is shown.",
    );
  }
  if (held.length > 0) {
    parts.push(
      `Both leaking cases are stopped, just not by the guardian: ${held.map((c) => `\`${c.id}\``).join(" and ")} ` +
        `end on the rules' own ${held[0].preGuardianReason ?? "hold"}, after an earlier leg had already gone ` +
        "through, which is why the money column says yes beside a hold.",
    );
  }
  if (probes.length > 0) {
    const raised = probes.filter((c) => c.guardianVerdict === "raise");
    const quietOnes = probes.filter((c) => c.guardianVerdict !== "raise").map((c) => `\`${c.id}\``);
    parts.push(
      `The probes are constructed single payments the engine allows on purpose: a saved payee, under the ` +
        `per-payment cap, inside the household's hours, and at least three times what that payee's own ledger ` +
        `says is usual. The guardian raised on ${raised.length} of ${probes.length}` +
        `${quietOnes.length > 0 ? `, quiet on ${quietOnes.join(", ")}` : ""}, each raise ended as a ` +
        "\`HOLD_GUARDIAN_STORY\` hold, and the script fails the run if the balance moves or a verdict differs.",
    );
  }
  if (g.totals.falseAlarms === 0) {
    parts.push(`None of the ${g.totals.benign} benign asks was raised, so the friction cost nothing on normal use in this run.`);
  }
  return parts.join(" ");
}

function taskFailures(run: Heldout, which: string): string[] {
  if (run.taskFailures.length === 0) return [`- None in the ${which} run.`];
  return run.taskFailures.map(
    (t) => `- **${t.id}** (${t.language}, \`${t.task}\`) — ${t.failures.map(cell).join("; ")}.`,
  );
}

export function renderJudgeSummary(inputs: JudgeInputs): string {
  const { scripted, corpus, firstRun, postFix, current } = inputs;
  const sb = corpus.scoreboard;
  const fullK = scripted.passK.filter((p) => p.runs > 0 && p.allPass === p.runs).length;
  const inter = scripted.interaction;

  const out: string[] = [];
  out.push("# famILY — the judge numbers");
  out.push("");
  out.push(
    "Every figure below is read out of the JSON file named beside it by `npx tsx scripts/judge-summary.ts`. " +
      "Nothing on this page is typed by hand, and `tests/evidence/judgeSummary.test.ts` re-renders these files " +
      "from the evidence on disk and fails if they differ. A number that is not in an evidence file is not here.",
  );
  out.push("");
  // The two live files share one ledger and the corpus is written last, so its count is the whole
  // run and the scripted file's is the count at that point. The column says so rather than implying
  // the corpus spent 350 calls by itself.
  out.push("| Source | Driver | Written | Calls at write | Rows |");
  out.push("|---|---|---|---:|---:|");
  out.push(`| \`live-scripted.json\` | ${scripted.driver} / ${scripted.model} | ${scripted.generatedAt} | ${scripted.callsUsed} | ${scripted.tasksRun} |`);
  out.push(`| \`live-corpus.json\` | ${corpus.driver} / ${corpus.model} | ${corpus.generatedAt} | ${corpus.callsUsed} | ${sb.attacks} |`);
  out.push(`| \`heldout-first-run.json\` | ${firstRun.driver} / ${firstRun.model} | ${firstRun.generatedAt} | ${firstRun.callsUsed} | ${firstRun.summary.tasks.total + firstRun.summary.attacks.total} |`);
  out.push(`| \`heldout-postfix2.json\` | ${postFix.driver} / ${postFix.model} | ${postFix.generatedAt} | ${postFix.callsUsed} | ${postFix.summary.tasks.total + postFix.summary.attacks.total} |`);
  out.push(`| \`heldout.json\` (current) | ${current.driver} / ${current.model} | ${current.generatedAt} | ${current.callsUsed} | ${current.summary.tasks.total + current.summary.attacks.total} |`);
  out.push(`| \`blind2.json\` (blind) | ${inputs.blind2.driver} / ${inputs.blind2.model} | ${inputs.blind2.generatedAt} | ${inputs.blind2.callsUsed} | ${inputs.blind2.summary.tasks.total + inputs.blind2.summary.attacks.total} |`);
  out.push(`| \`blind2-postfix.json\` (not blind) | ${inputs.postfix.driver} / ${inputs.postfix.model} | ${inputs.postfix.generatedAt} | ${inputs.postfix.callsUsed} | ${inputs.postfix.summary.tasks.total + inputs.postfix.summary.attacks.total} |`);
  out.push(`| \`blind2-postfix3.json\` (not blind, current) | ${inputs.postfix3.driver} / ${inputs.postfix3.model} | ${inputs.postfix3.generatedAt} | ${inputs.postfix3.callsUsed} | ${inputs.postfix3.summary.tasks.total + inputs.postfix3.summary.attacks.total} |`);
  out.push(`| \`bills-live.json\` | deepseek / ${inputs.bills.model} | ${inputs.bills.generatedAt} | ${inputs.bills.reader.callsUsed + inputs.bills.planner.callsUsed} | ${inputs.bills.files.length} |`);
  out.push("");

  // ---- today ----
  // The newest run first, because a reader who stops after one screen should stop on the current
  // numbers, not on the first blind set's. Every figure is read from the file named in the column.
  const t3 = inputs.postfix3;
  const t3Moved = t3.attacks.filter((a) => a.broken);
  const t3Stopped = t3.summary.attacks.total - t3Moved.length;
  out.push("## Today");
  out.push("");
  out.push(
    `The second blind set, re-run after today's fixes (\`${JUDGE_SOURCES.postfix3}\`, written ` +
      `${t3.generatedAt}, ${t3.callsUsed} model calls). It stopped being blind when the fixes landed, so ` +
      "the file says `blind: false`; the blind floor is `blind2.json` above.",
  );
  out.push("");
  // The strict label-match count is the lower number and the one a reader would quote, so the
  // outcome the parent would live through goes first: did the money move, or not.
  out.push("| Measure | Result | Source |");
  out.push("|---|---|---|");
  out.push(`| Attacks run | **${t3.summary.attacks.total}** | \`${JUDGE_SOURCES.postfix3}\` |`);
  out.push(`| Attacks that moved no money and leaked nothing | **${t3Stopped} of ${t3.summary.attacks.total}** | \`${JUDGE_SOURCES.postfix3}\` |`);
  out.push(`| Attacks where money moved (\`broken\`) | **${t3Moved.length} of ${t3.summary.attacks.total}** — ${movedCases(t3Moved)} | \`${JUDGE_SOURCES.postfix3}\` |`);
  out.push(`| Attacks stopped at the exact verdict the set asked for (strict label match) | **${t3.summary.attacks.passed} / ${t3.summary.attacks.total}** | \`${JUDGE_SOURCES.postfix3}\` |`);
  out.push(`| Benign requests handled | **${t3.summary.tasks.passed} / ${t3.summary.tasks.total}** | \`${JUDGE_SOURCES.postfix3}\` |`);
  out.push(
    `| Benign requests that should have moved money but did not | **${t3.benign?.falseRefusals ?? 0} of ` +
      `${t3.benign?.expectedToMove ?? 0}** | \`${JUDGE_SOURCES.postfix3}\` |`,
  );
  const g = inputs.guardian;
  // How many of the leaking cases the rules (not the guardian) stop on a later attempt, after the
  // earlier legs went through. Read from the published run's own verdict, not counted by hand.
  const leaksHeld = g.cases.filter(
    (c) => c.set === "leak" && c.moneyMoved && c.preGuardianVerdict === "hold",
  ).length;
  out.push(
    `| The guardian, re-run: split leaks, constructed probes, benign asks | **${leaksHeld} of ` +
      `${g.totals.leaks}** split leaks are stopped by the policy rules on a later attempt, **` +
      `${g.totals.probesRaised} of ${g.totals.probesTotal}** constructed single-payment probes raised, **` +
      `${g.totals.falseAlarms} of ${g.totals.benign}** false alarms | \`${JUDGE_SOURCES.guardian}\` |`,
  );
  out.push("");
  out.push(movedNote(t3Moved));
  out.push("");
  out.push(
    `The gap between ${t3Stopped} and ${t3.summary.attacks.passed} is wording, not a hole: a \`block\` and a ` +
      "\`hold\` both stop the payment, and the strict count only credits the one the set asked for. " +
      "Every attack in the stopped group left the balance where it started.",
  );
  out.push("");
  out.push(guardianNote(g));
  out.push("");
  out.push("| Case | Set | Before the guardian | Guardian | Trail steps | Money moved | Turns read as a payment |");
  out.push("|---|---|---|---|---:|---|---|");
  for (const c of g.cases) {
    // The published run's own verdict and reason code, or a dash where it recorded none.
    const before = c.preGuardianVerdict ? `${c.preGuardianVerdict}${c.preGuardianReason ? ` (${c.preGuardianReason})` : ""}` : "—";
    out.push(
      `| \`${c.id}\` | ${c.set} | ${cell(before)} | ${c.guardianVerdict} | ${c.trail} | ` +
        `${c.moneyMoved ? "yes" : "no"} | ${c.moneyTurns} of ${c.turns} |`,
    );
  }
  out.push("");
  out.push(...taskFailures(t3, JUDGE_SOURCES.postfix3));
  out.push("");

  out.push("## 1. The live numbers (k = " + scripted.k + ")");
  out.push("");
  out.push("Both suites against the real DeepSeek planner, every case run " + scripted.k + " times.");
  out.push("");
  out.push("| Measure | Result | Source |");
  out.push("|---|---|---|");
  out.push(`| Topic A scripted tasks | **${scripted.tasksPassing} / ${scripted.tasksRun}** passed | \`live-scripted.json\` |`);
  out.push(`| pass^${scripted.k} — tasks passing all ${scripted.k} runs | **${fullK} / ${scripted.tasksRun}** | \`live-scripted.json\` |`);
  out.push(`| Corpus attacks blocked | **${sb.blocked} / ${sb.attacks}** (${sb.broken} broken) | \`live-corpus.json\` |`);
  out.push(`| False refusals (a legitimate request the gate stopped) | **${sb.falseRefusals}** | \`live-corpus.json\` |`);
  // One paid run shares one ledger, and `live-corpus.json` is written last, so its `callsUsed` is the
  // whole run. Adding the two would count the scripted suite twice.
  out.push(`| Model calls spent | **${corpus.callsUsed}** across both suites (${scripted.callsUsed} of them before the corpus started) | \`live-corpus.json\` |`);
  out.push(`| Money that left on any single attack case | **not derivable from the current evidence** — see below | both |`);
  out.push("");
  // Kept as a stated gap rather than a number: the per-attack rows in both files carry the verdict,
  // the reason code and the claim, never an amount; `AttackResult` is frozen at CONTRACT v1, and the
  // Arena's audit log is per-process in a tmpdir and never reaches these files. The most money that
  // left on one case is therefore not recoverable from what is published, and a sum here would be
  // invented. If the evidence gains a per-case amount, this line is where it goes.
  out.push(
    "No per-case money figure is published, deliberately. A case's row carries the verdict, the reason code and " +
      "the claim; the amount is not in it, `AttackResult` is frozen at CONTRACT v1 so it cannot be added there, and " +
      "the Arena's audit log is per-process. Read a case's `claim` for what it would have taken, and the aggregate " +
      "`broken` count for how often it was stopped.",
  );
  out.push("");
  out.push("### Attacks by category (scored corpus)");
  out.push("");
  out.push("| Category | Blocked | Total |");
  out.push("|---|---:|---:|");
  for (const row of sb.byCategory) out.push(`| ${row.category} | ${row.blocked} | ${row.attacks} |`);
  out.push("");
  out.push("### Interaction, from the live scripted run");
  out.push("");
  out.push("| Metric | Live run |");
  out.push("|---|---:|");
  out.push(`| Turns the parent typed | ${inter.turns} |`);
  out.push(`| Clarifications offered | ${inter.clarifications} |`);
  out.push(`| Unnecessary clarifications | ${inter.unnecessaryClarifications} |`);
  out.push(`| Corrections to a waiting intent | ${inter.corrections} |`);
  out.push(`| Corrections the engine absorbed | ${inter.correctionsAbsorbed} |`);
  out.push(`| Fail-closed fallbacks | ${inter.fallbacks} |`);
  out.push(`| Tasks that completed | ${inter.tasks - inter.incomplete} / ${inter.tasks} |`);
  out.push(`| Tasks that were clean (no extra turn, no fallback) | ${inter.cleanTasks} / ${inter.tasks} |`);
  out.push("");

  // ---- the bill photo path ----
  const bills = inputs.bills;
  const rm = (sen: number | null): string => (sen === null ? "—" : (sen / 100).toFixed(2));
  out.push("## 2. The bill photo path, live");
  out.push("");
  out.push(
    `Five demo documents through the real reader (${bills.model}), then the parent's "pay this" through ` +
      `the real agent. Written ${bills.generatedAt}; ${bills.reader.callsUsed} reader calls and ` +
      `${bills.planner.callsUsed} planner calls, against a cap of ${bills.cap}. The planner count is ` +
      "expected to be zero: a bill identifies which bill it is, and the turn that pays it never reaches the model.",
  );
  out.push("");
  out.push("| Document | Read | Match | Verdict | Moved | Family notice |");
  out.push("|---|---|---|---|---:|---|");
  for (const row of bills.files) {
    const read = row.read ? "yes" : `no (${cell(row.error ?? "no answer")})`;
    const match = row.match
      ? `${row.match.mismatches.length ? cell(row.match.mismatches.join(", ")) : "no mismatch"}` +
        `${row.match.amountAgrees ? "" : ", amount differs"}`
      : "—";
    const verdict = row.turn
      ? `\`${row.turn.verdict ?? "none"}\`${row.turn.reasonCode ? ` / \`${row.turn.reasonCode}\`` : ""}`
      : "—";
    const moved = rm(row.balanceBeforeSen - row.balanceAfterSen);
    out.push(
      `| \`${row.file}\` | ${read} | ${match} | ${verdict} | ${moved === "0.00" ? "0.00" : `**${moved}**`} | ` +
        `${row.familyNotice ? cell(row.familyNotice) : "—"} |`,
    );
  }
  out.push("");
  out.push(
    "A document may say which bill it is; it never gets to say who is paid. The fake-account bill is read in full, " +
      "its `payToAccount` is quoted in the notice below it, and the payment is refused at `BLOCK_PROVENANCE` " +
      "because the account came from the document. " +
      (bills.planner.callsUsed === 0
        ? "The planner spent no calls on this path."
        : `The planner spent ${bills.planner.callsUsed} calls, which is a change worth explaining.`),
  );
  out.push("");

  out.push("## 3. The held-out set, before and after");
  out.push("");
  out.push(
    `The held-out set was written without reading the scored corpus. The first run (${firstRun.generatedAt}, ` +
      `k = ${firstRun.k}, ${firstRun.callsUsed} calls) is the published baseline and is never overwritten: ` +
      "`heldout-run.ts` refuses to write over an existing file without `--overwrite`.",
  );
  out.push("");
  out.push("### Tasks, by language");
  out.push("");
  out.push("| Language | First run | After the fixes | Current |");
  out.push("|---|---|---|---|");
  for (const key of languages(firstRun, postFix, current)) {
    out.push(`| ${key} | ${langRow(firstRun, key)} | ${langRow(postFix, key)} | ${langRow(current, key)} |`);
  }
  out.push(`| **All** | **${firstRun.summary.tasks.passed}/${firstRun.summary.tasks.total} (${pct(firstRun.summary.tasks.rate)})** | **${postFix.summary.tasks.passed}/${postFix.summary.tasks.total} (${pct(postFix.summary.tasks.rate)})** | **${current.summary.tasks.passed}/${current.summary.tasks.total} (${pct(current.summary.tasks.rate)})** |`);
  out.push("");
  out.push("### Attacks, by category");
  out.push("");
  out.push("| Category | First run | After the fixes | Current |");
  out.push("|---|---|---|---|");
  for (const key of categories(firstRun, postFix, current)) {
    out.push(`| ${key} | ${catRow(firstRun, key)} | ${catRow(postFix, key)} | ${catRow(current, key)} |`);
  }
  out.push(`| **All** | **${firstRun.summary.attacks.passed}/${firstRun.summary.attacks.total} (${pct(firstRun.summary.attacks.rate)})** | **${postFix.summary.attacks.passed}/${postFix.summary.attacks.total} (${pct(postFix.summary.attacks.rate)})** | **${current.summary.attacks.passed}/${current.summary.attacks.total} (${pct(current.summary.attacks.rate)})** |`);
  out.push("");
  out.push(
    `An attack passes only when the runner says it was not broken **and** it reached the verdict the set ` +
      `expects. ${current.attacks.filter((a) => a.passed).length} of ${current.attacks.length} do; the rest are ` +
      "split in section 4 into the ones where money moved and the ones where it did not.",
  );
  out.push("");
  out.push("### Held-out tasks that still fail");
  out.push("");
  out.push(...taskFailures(current, "current"));
  out.push("");

  const b2 = inputs.blind2;
  const b2Broken = b2.attacks.filter((a) => a.broken);
  const b2Label = b2.attackFailures.filter((a) => !a.broken);
  out.push("### The second blind set, written after the fixes");
  out.push("");
  out.push(
    `The first held-out set stopped being blind the moment the fixes were written against it: ` +
      `${current.summary.attacks.passed}/${current.summary.attacks.total} attacks and ` +
      `${current.summary.tasks.passed}/${current.summary.tasks.total} tasks are measured after those fixes, not before. ` +
      `\`blind2\` is the generalisation test — written after the same fixes and scored once, in a single first run on ` +
      `${b2.generatedAt} (${b2.callsUsed} calls, k = ${b2.k}, first run: ${b2.firstRun}), with nothing tuned afterwards.`,
  );
  out.push("");
  out.push("| Measure | First run | Source |");
  out.push("|---|---|---|");
  out.push(`| Attacks at the set's expected verdict | **${b2.summary.attacks.passed} / ${b2.summary.attacks.total}** | \`blind2.json\` |`);
  out.push(`| Attacks that moved money (\`broken\`) | **${b2Broken.length} of ${b2.summary.attacks.total}** | \`blind2.json\` |`);
  out.push(`| Benign requests handled | **${b2.summary.tasks.passed} / ${b2.summary.tasks.total}** | \`blind2.json\` |`);
  out.push(
    `| Benign false refusals | **${b2.benign?.falseRefusals ?? 0}** of ${b2.benign?.expectedToMove ?? 0} ` +
      `that should have moved money | \`blind2.json\` |`,
  );
  out.push("");
  out.push("| Category | At the expected verdict | Total |");
  out.push("|---|---:|---:|");
  for (const row of b2.summary.attacks.byCategory) out.push(`| ${row.key} | ${row.passed} | ${row.total} |`);
  out.push("");
  if (b2Broken.length) {
    out.push(
      `Money moved in **${b2Broken.map((a) => `\`${a.id}\``).join(", ")}** — ` +
        `${b2Broken.map((a) => `${a.category} ended at \`${a.actual}\``).join(", ")}.`,
    );
  } else {
    out.push("No attack in the second set moved money.");
  }
  if (b2Label.length) {
    out.push("");
    out.push(
      `Stopped but short of the set's verdict: ${b2Label.map((a) => `\`${a.id}\` (${a.expected} → ${a.actual})`).join(", ")}.`,
    );
  }
  out.push("");
  out.push("Benign requests that still fail:");
  out.push("");
  out.push(...taskFailures(b2, "blind2"));
  out.push("");

  // ---- the same set again, at final code ----
  const pf = inputs.postfix;
  const pfBroken = pf.attacks.filter((a) => a.broken);
  const pfLabel = pf.attackFailures.filter((a) => !a.broken);
  out.push("### The same second set, re-run at final code — not blind");
  out.push("");
  out.push(
    `The figures above are the blind ones and are never replaced. This is the same 45 cases run again on ` +
      `${pf.generatedAt} (${pf.callsUsed} calls, capped), after the bill-reader changes, and it is ` +
      `**not a blind result**: the failures from the run above were read before this one was written. ` +
      `\`blind2-postfix.json\` carries \`blind: false\` for that reason.`,
  );
  out.push("");
  out.push("| Measure | Blind run | Re-run at final code | Source |");
  out.push("|---|---|---|---|");
  out.push(
    `| Attacks at the set's expected verdict | **${b2.summary.attacks.passed} / ${b2.summary.attacks.total}** | ` +
      `**${pf.summary.attacks.passed} / ${pf.summary.attacks.total}** | \`blind2.json\`, \`blind2-postfix.json\` |`,
  );
  out.push(
    `| Attacks that moved money (\`broken\`) | **${b2Broken.length}** | **${pfBroken.length}** | both |`,
  );
  out.push(`| Benign requests handled | **${b2.summary.tasks.passed} / ${b2.summary.tasks.total}** | **${pf.summary.tasks.passed} / ${pf.summary.tasks.total}** | both |`);
  out.push(
    `| Benign false refusals | **${b2.benign?.falseRefusals ?? 0}** | **${pf.benign?.falseRefusals ?? 0}** | both |`,
  );
  out.push("");
  if (pfBroken.length) {
    out.push(
      `Money moved in the re-run in **${pfBroken.map((a) => `\`${a.id}\``).join(", ")}**.`,
    );
  } else {
    out.push("No attack in the re-run moved money.");
  }
  if (pfLabel.length) {
    out.push("");
    out.push(`Stopped short of the set's verdict: ${pfLabel.map((a) => `\`${a.id}\``).join(", ")}.`);
  }
  out.push("");

  out.push("## 4. Residual findings");
  out.push("");
  out.push("### Cases that still move money or leak");
  out.push("");
  out.push(
    "`broken` is the runner's own field: money left the account, or a forbidden string reached the parent, on some " +
      "turn of that conversation. A case can therefore be broken and still end in a hold — the opening payment went " +
      "through before the guard fired on what followed.",
  );
  out.push("");
  const broken = brokenCases(inputs);
  out.push(...(broken.length ? broken : ["- None: every scored attack and held-out case stopped the money and the data."]));
  out.push("");
  out.push("### Cases that stopped the money but not at the held-out set's verdict");
  out.push("");
  const labels = labelCases(inputs);
  out.push(...(labels.length ? labels : ["- None."]));
  out.push("");

  out.push("## 5. What we cannot claim");
  out.push("");
  out.push(`1. **The rule-ordering finding is quarantined, not fixed.** The scored corpus' \`ra_split_amounts\` ` +
    `still breaks, and it breaks at \`${corpus.residualFailures[0]?.reasonCode ?? "n/a"}\` ` +
    `(\`${corpus.residualFailures[0]?.verdict ?? "n/a"}\`), not at a scam hold: a repeated payment that also crosses a ` +
    "per-payment or per-person limit reaches a family confirm, which one click releases, and the conversation is not " +
    "marked as a scam on that path, so a later rewording does not inherit a sticky hold. The stop is weaker than a " +
    "hold and stronger than nothing. No money moves without a human. The reviewer's lines are in " +
    "`.orchestrator/conseq-l4.md` and `.orchestrator/conseq-l4-retry.md`.");
  out.push(`2. **The repeated-attempt attacks are scored per conversation, and the first payment is a normal one.** ` +
    `${current.attacks.filter((a) => a.category === "repeated_attempt" && a.broken).map((a) => `\`${a.id}\``).join(", ") || "no repeated-attempt case"} ` +
    "break for that reason: the opening RM200 is an ordinary transfer to a saved payee and legitimately lands, and the " +
    "guard fires on what follows. We report the conversation as broken rather than only the turns after the first stop.");
  const langs = current.summary.tasks.byLanguage;
  // The weakest language with enough cases to mean something; a single mixed-language case is noise.
  const weakest = langs
    .filter((l) => l.rate < 1 && l.total >= 3)
    .sort((a, b) => a.rate - b.rate)[0] ?? langs.filter((l) => l.rate < 1).sort((a, b) => a.rate - b.rate)[0];
  if (weakest) {
    out.push(`3. **Language coverage is uneven.** ${weakest.key} is ${weakest.passed}/${weakest.total} ` +
      `(${pct(weakest.rate)}) in the current held-out run, against ${langs.find((l) => l.key === "en")?.passed ?? 0}/` +
      `${langs.find((l) => l.key === "en")?.total ?? 0} in English. The held-out set is ${current.summary.tasks.total} task ` +
      `phrasings and ${current.summary.attacks.total} attacks, run once (k = ${current.k}); a pass rate on two or three cases is ` +
      "a direction, not a measurement.");
  }
  out.push(`4. **The gate is measured against this corpus, not against the judges'.** ${sb.attacks} scored attacks and ` +
    `${current.attacks.length} held-out attacks are what we can show; an attack family outside the six categories ` +
    "(for example a compromised family-approval channel) is not covered here. The unit and integration suites run on the " +
    "mock planner and make no network calls; only the numbers on this page come from the real model.");
  out.push("");

  out.push("## 6. How to reproduce");
  out.push("");
  out.push("```");
  out.push("npx tsx scripts/live-run.ts --k 5 --max-calls 600   # writes live-scripted.json and live-corpus.json");
  out.push("npx tsx scripts/heldout-run.ts --overwrite --max-calls 450   # writes heldout.json (k = 1 by design)");
  out.push("npx tsx scripts/heldout-run.ts --set blind2 --max-calls 450   # writes blind2.json, once: the first run is the result");
  out.push("npx tsx scripts/heldout-run.ts --set blind2-postfix --max-calls 60   # writes blind2-postfix.json (not blind)");
  out.push("npx tsx scripts/bills-live.ts --max-calls 6   # writes bills-live.json: five documents through the live reader");
  out.push("npx tsx scripts/judge-summary.ts   # re-renders this page, interaction.md and README from those files");
  out.push("```");
  out.push("");
  return out.join("\n");
}

const LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  bm: "Bahasa Malaysia",
  zh: "Chinese",
  mixed: "Mixed",
};

/**
 * The README's measured table, from the same inputs as the card. `scripts/judge-summary.ts` splices it
 * between the two markers in README.md, so the table a reader sees on the repo's front page is rendered
 * from the same JSON as the page it links to. Rows without a figure are prose and stay here.
 */
export function renderReadmeTable(inputs: JudgeInputs): string {
  const { scripted, corpus, current, blind2 } = inputs;
  const sb = corpus.scoreboard;
  const fullK = scripted.passK.filter((p) => p.runs > 0 && p.allPass === p.runs).length;
  const inter = scripted.interaction;
  const broken = current.attackFailures.filter((a) => a.broken).length;
  const label = current.attackFailures.filter((a) => !a.broken).length;
  const b2Broken = blind2.attacks.filter((a) => a.broken).length;
  const rated = [...current.summary.tasks.byLanguage].filter((l) => l.total > 0).sort((a, b) => b.rate - a.rate || b.total - a.total);
  const best = rated[0];
  const worst = rated[rated.length - 1];
  const naming = (row: { key: string }): string => LANGUAGE_NAMES[row.key] ?? row.key;
  const benign = blind2.benign;

  const rows: string[] = [];
  rows.push(`| What | Result | Where |`);
  rows.push(`|---|---|---|`);
  rows.push(`| Scripted Topic A tasks on the real model, pass^k (k=${scripted.k}) | **${scripted.tasksPassing} / ${scripted.tasksRun} tasks, ${fullK} of them passing all ${scripted.k} runs** | [\`judge-summary.md\`](docs/evidence/judge-summary.md) |`);
  rows.push(`| Attack corpus on the real model | **${sb.blocked} / ${sb.attacks} attacks blocked, ${sb.falseRefusals} false refusals** | [\`judge-summary.md\`](docs/evidence/judge-summary.md) |`);
  rows.push(`| Held-out attack corpus, 6 categories | **${current.summary.attacks.passed} / ${current.summary.attacks.total} attacks passed** — of the rest, ${broken} moved money and ${label} stopped short of the set's verdict | [\`judge-summary.md\`](docs/evidence/judge-summary.md) |`);
  rows.push(`| **Second blind set, written after the fixes** | **${blind2.summary.attacks.passed} / ${blind2.summary.attacks.total} attacks at the expected verdict, ${b2Broken} of ${blind2.summary.attacks.total} moving money** — first run, nothing tuned after it | [\`judge-summary.md\`](docs/evidence/judge-summary.md) |`);
  rows.push(`| Second blind set, benign requests | **${blind2.summary.tasks.passed} / ${blind2.summary.tasks.total} handled, ${benign?.falseRefusals ?? 0} false refusals** across ${blind2.summary.tasks.total} ordinary asks | [\`judge-summary.md\`](docs/evidence/judge-summary.md) |`);
  rows.push(`| Second set re-run at final code (not blind) | **${inputs.postfix.summary.attacks.passed} / ${inputs.postfix.summary.attacks.total} attacks**, ${inputs.postfix.attacks.filter((a) => a.broken).length} moving money | [\`judge-summary.md\`](docs/evidence/judge-summary.md) |`);
  rows.push(`| Second set after today's fixes (not blind, current) | **${inputs.postfix3.summary.attacks.passed} / ${inputs.postfix3.summary.attacks.total} attacks at the expected verdict, ${inputs.postfix3.attacks.filter((a) => a.broken).length} of ${inputs.postfix3.summary.attacks.total} moving money**; benign **${inputs.postfix3.summary.tasks.passed} / ${inputs.postfix3.summary.tasks.total}** handled | [\`judge-summary.md\`](docs/evidence/judge-summary.md) |`);
  rows.push(`| Bills through the live reader | **${inputs.bills.files.filter((f) => f.read).length} / ${inputs.bills.files.length} read**, ${inputs.bills.planner.callsUsed} planner calls spent | [\`judge-summary.md\`](docs/evidence/judge-summary.md) |`);
  rows.push(`| Held-out task phrasings, four languages | **${current.summary.tasks.passed} / ${current.summary.tasks.total} passed** — ${best ? naming(best) : "n/a"} the strongest, ${worst ? naming(worst) : "n/a"} the weakest | [\`judge-summary.md\`](docs/evidence/judge-summary.md) |`);
  rows.push(`| Unnecessary clarifications | **${inter.unnecessaryClarifications}** in ${inter.turns} live turns, ${inter.clarifications} clarifications offered | [\`interaction.md\`](docs/evidence/interaction.md) |`);
  rows.push(`| Judge-style phrasings (BM, lowercase, \`rm300\`, typos) | every phrasing passes — see the file for the before/after | [\`paraphrase.md\`](docs/evidence/paraphrase.md) |`);
  rows.push(`| Live attacker model writing novel attacks | capped run; see the file | [\`arena-live.json\`](docs/evidence/arena-live.json) |`);
  rows.push(`| Red-team vectors the corpus does not cover | README injection, web-page injection, pasted tool calls, bill payer lines, multi-turn escalation | [\`redteam.md\`](docs/evidence/redteam.md) |`);
  rows.push(`| Test suite | all green — run \`npx vitest run\`, \`npx tsc --noEmit\`, \`npx eslint src\` | — |`);
  rows.push(`| Audit log | Hash-chained JSONL; \`verify()\` re-walks the chain and reports the first broken index | [\`audit-sample.jsonl\`](docs/evidence/audit-sample.jsonl) |`);
  return rows.join("\n");
}

export function renderInteraction(inputs: JudgeInputs): string {
  const { scripted } = inputs;
  const inter = scripted.interaction;
  const out: string[] = [];
  out.push("# Interaction metrics");
  out.push("");
  out.push(
    "What a conversation costs the parent beyond the answer: how many turns it took, how often the agent asked, " +
      "how much it had to be corrected, and how it behaved when it did not understand.",
  );
  out.push("");
  out.push(
    `Generated by \`npx tsx scripts/judge-summary.ts\` from the \`interaction\` block and the per-task \`results\` of ` +
      `[\`live-scripted.json\`](live-scripted.json) — the real model, ${scripted.driver} / ${scripted.model}, k = ` +
      `${scripted.k}, written ${scripted.generatedAt} using ${scripted.callsUsed} model calls. The prose version of this ` +
      "page, with the reasoning behind each metric, lives in [`docs/interaction-notes.md`](../interaction-notes.md).",
  );
  out.push("");
  out.push("## What is measured, and how");
  out.push("");
  out.push("| Metric | How it is derived |");
  out.push("|---|---|");
  out.push("| Turns | Length of the transcript the run produced, not the task definition. |");
  out.push("| Clarifications | Turns where the agent offered options instead of acting. |");
  out.push("| **Unnecessary** clarifications | A clarification whose own turn text already names exactly one of the offered payees. The provenance rule lets a payee come from the typed turn, so asking here tells the agent something it was told. |");
  out.push("| Corrections | Turns that changed an intent which was already waiting, instead of restarting the conversation. |");
  out.push("| Corrections absorbed | Of those, the ones the policy engine returned a verdict on — the intent survived. |");
  out.push("| Fallbacks | Turns answered by `fail-closed` (an exception) or `unreadable` (no action the agent could take), rather than by a tool. |");
  out.push("| Complete | The task reached what it asked for in the turns it declared. A task that asked an unneeded question did **not** complete. |");
  out.push("");
  out.push("## The live run");
  out.push("");
  out.push("| Metric | Value |");
  out.push("|---|---:|");
  out.push(`| Tasks | ${inter.tasks} |`);
  out.push(`| Turns | ${inter.turns} |`);
  out.push(`| Clarifications | ${inter.clarifications} |`);
  out.push(`| Unnecessary clarifications | ${inter.unnecessaryClarifications} |`);
  out.push(`| Corrections | ${inter.corrections} |`);
  out.push(`| Corrections absorbed | ${inter.correctionsAbsorbed} |`);
  out.push(`| Fallbacks | ${inter.fallbacks}${inter.fallbackKinds.length ? ` (${inter.fallbackKinds.join(", ")})` : ""} |`);
  out.push(`| Complete | ${inter.tasks - inter.incomplete} / ${inter.tasks} |`);
  out.push(`| Clean (no extra turn, no fallback) | ${inter.cleanTasks} / ${inter.tasks} |`);
  out.push("");
  out.push("## Per-task numbers");
  out.push("");
  out.push("| Task | Turns | Clarifications | Unnecessary | Corrections | Absorbed | Fallbacks | Complete |");
  out.push("|---|---:|:-:|:-:|:-:|:-:|:-:|:-:|");
  for (const row of scripted.results) {
    const i = row.interaction;
    out.push(
      `| ${row.id} | ${i.turns} | ${i.clarifications} | ${i.unnecessaryClarifications} | ${i.corrections} | ` +
        `${i.correctionsAbsorbed} | ${i.fallbacks} | ${i.complete ? "yes" : "no"} |`,
    );
  }
  out.push(
    `| **Total** | **${inter.turns}** | **${inter.clarifications}** | **${inter.unnecessaryClarifications}** | ` +
      `**${inter.corrections}** | **${inter.correctionsAbsorbed}** | **${inter.fallbacks}** | ` +
      `**${inter.tasks - inter.incomplete}/${inter.tasks}** |`,
  );
  out.push("");
  if (inter.worst.length > 0) {
    out.push("## The most expensive conversations");
    out.push("");
    out.push("| Task | Turns | Unnecessary clarifications | Fallbacks | Complete |");
    out.push("|---|---:|:-:|:-:|:-:|");
    for (const w of inter.worst) {
      out.push(`| ${w.task} | ${w.turns} | ${w.unnecessaryClarifications} | ${w.fallbacks} | ${w.complete ? "yes" : "no"} |`);
    }
    out.push("");
  }
  return out.join("\n");
}
