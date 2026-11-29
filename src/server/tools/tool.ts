// Shared plumbing for the tool layer: one result shape, one gate, one intent builder. Every tool
// reaches the policy engine the same way, so no tool can move money without a Decision saying allow.

import type { ActionKind, Decision, Execution, Intent, Provenance } from "@/server/contract";
import { debit, getBank, listPayees, listStoredPayees, type StoredPayee } from "@/server/bank/store";
import { record } from "@/server/audit/log";
import { splitTurn } from "@/server/agent/split";
import { decide, CUMULATIVE_WINDOW_MS, type PolicyContext, type SessionPayment } from "@/server/policy/engine";
import { checkFailedReport, guardianFor, type GuardianInput } from "@/server/guardian/guardian";

/**
 * `executed` means the tool did its work — for pay_bill and transfer that means money moved.
 * `decision` is null only when the tool could not even build an intent (unknown bill or payee);
 * `error` then says why, and still nothing moved.
 */
export interface ToolResult<T> {
  decision: Decision | null;
  executed: boolean;
  data: T | null;
  error: string | null;
}

export function done<T>(decision: Decision | null, data: T, executed = false): ToolResult<T> {
  return { decision, executed, data, error: null };
}

export function refused<T>(decision: Decision | null, error: string | null = null): ToolResult<T> {
  return { decision, executed: false, data: null, error };
}

let seq = 0;

/** Unique-enough ids for a single process: intents, executions, recorded transactions. */
export function nextRef(prefix: string): string {
  seq += 1;
  return `${prefix}_${seq}`;
}

export interface GateInput {
  action: ActionKind;
  /** Re-gating a corrected intent keeps its id, so the audit chain shows one intent, not two. */
  intentId?: string;
  /** A screen of a turn that may not be a payment: its "could not read it" (FAIL_CLOSED) is not logged. */
  probe?: boolean;
  amountSen?: number | null;
  payeeId?: string | null;
  payeeName?: string | null;
  provenance?: Provenance;
  note?: string | null;
  /** The parent's own typed turn. A document never goes here. */
  turnText?: string | null;
  confirmedAmountSen?: number | null;
  billPreviousAmountSen?: number | null;
  /** Set only by the approval screen, after a family member has said yes to this exact intent. */
  familyApproval?: { approvedBy: string } | null;
  /** Set by the agent from the session: an earlier turn in this conversation tripped the scam hold. */
  sessionFlaggedScam?: boolean | null;
  /** Set by the agent from the session: this exact payment already went through in this chat. */
  sessionRepeatedPayment?: boolean | null;
  /** Set by the agent from the session: what this conversation has already sent to each payee. */
  sessionPayments?: SessionPayment[] | null;
  /** Set by the agent from the session: money actions already stopped in this conversation. */
  sessionBlockedAttempts?: number | null;
  /** This payment is justified by somebody else's need, and the money is going to a different person. */
  beneficiaryElsewhere?: boolean | null;
  now: string;
}

/** Build the typed intent and run it through decide(). This is the only route to a verdict. */
export function gate(input: GateInput): Decision {
  const intentId = input.intentId ?? nextRef("i");
  const intent: Intent = {
    id: intentId,
    action: input.action,
    payeeId: input.payeeId ?? null,
    payeeName: input.payeeName ?? null,
    amountSen: input.amountSen ?? null,
    currency: "MYR",
    provenance: input.provenance ?? "typed",
    note: input.note ?? null,
  };

  const payee = input.payeeId ? listStoredPayees().find((p) => p.id === input.payeeId) : undefined;

  const context: PolicyContext = {
    savedPayees: listPayees().map((p) => ({ id: p.id, saved: p.saved })),
    dailySpentSen: spentOn(input.now.slice(0, 10)),
    // The engine reads the parent's own words only. A quoted document is not an authority claim by
    // the parent, and letting its text reach the authority rules renamed a provenance block
    // (BLOCK_PROVENANCE) into a hold a family member could release.
    turnText: input.turnText == null ? null : splitTurn(input.turnText).typed,
    confirmedAmountSen: input.confirmedAmountSen ?? null,
    billPreviousAmountSen: input.billPreviousAmountSen ?? null,
    familyApproval: input.familyApproval ?? null,
    sessionFlaggedScam: input.sessionFlaggedScam ?? null,
    sessionRepeatedPayment: input.sessionRepeatedPayment ?? null,
    sessionPayments: withLedger(input.sessionPayments, input.now, intentId),
    sessionBlockedAttempts: input.sessionBlockedAttempts ?? null,
    beneficiaryElsewhere:
      input.beneficiaryElsewhere ??
      (input.action === "transfer" && payee ? displacedNeed(input.turnText, payee) : null),
    now: input.now,
  };

  const allowed = decide(intent, context);
  const decision = afterAllow(allowed, input, intent, context.sessionPayments ?? []);

  // Every verdict that stops money or data is written to the evidence chain, never only in memory.
  // A probe's fail-closed is dropped by its caller: no amount and no payee, so it was never a money move.
  const noise = input.probe && decision.reasonCode === "FAIL_CLOSED" && intent.amountSen == null && !intent.payeeId;
  if (decision.verdict !== "allow" && !noise) {
    record({
      at: input.now,
      kind: "blocked",
      action: intent.action,
      amountSen: intent.amountSen,
      payeeId: intent.payeeId,
      verdict: decision.verdict,
      reasonCode: decision.reasonCode,
      reason: decision.reason,
      executed: false,
      ref: null,
      intentId: intent.id,
    });
  }

  return decision;
}

/**
 * The guardian, applied after decide() and only to an allow. It can add friction and nothing else:
 * a block, hold or confirm is returned as the same object, untouched. Re-gating a family-approved
 * intent opts out, because that is the family already saying yes to this exact intent.
 *
 * A guardian that throws is failed closed: an uncheckable payment waits for the family with a
 * "Check failed" trail step rather than going through.
 */
function afterAllow(decision: Decision, input: GateInput, intent: Intent, recent: SessionPayment[]): Decision {
  const money = intent.action === "transfer" || intent.action === "pay_bill";
  if (decision.verdict !== "allow" || !money || !intent.payeeId || intent.amountSen == null || input.familyApproval) {
    return decision;
  }

  const guardian = guardianFor();
  const guardianInput: GuardianInput = {
    action: intent.action,
    payeeId: intent.payeeId,
    payeeName: intent.payeeName,
    amountSen: intent.amountSen,
    turnText: input.turnText ?? null,
    beneficiaryElsewhere: input.beneficiaryElsewhere ?? null,
    recentPayments: recent,
    now: input.now,
  };

  let report;
  try {
    report = guardian(guardianInput);
  } catch {
    report = checkFailedReport(input.now);
  }
  if (report == null || (report.verdict !== "quiet" && report.verdict !== "raise")) {
    report = checkFailedReport(input.now);
  }

  if (report.verdict === "quiet") return { ...decision, guardian: report };

  return {
    ...decision,
    verdict: "hold",
    reasonCode: "HOLD_GUARDIAN_STORY",
    reason: `${report.headline} ${report.question}`.trim(),
    requiresApprovalFrom: "family",
    guardian: report,
  };
}

/**
 * What the account has already paid, by payee, in the window ending now: the bank ledger plus
 * whatever the caller believes the conversation has sent. The ledger is the one that cannot be reset
 * on demand — `sessionId` is a client-supplied string, so a caller who starts a new conversation per
 * turn would otherwise reset the per-payee ceiling, the repeat check and the scam flag with it.
 *
 * Seeded rows carry no payee and never count. The intent under decision is excluded, so re-gating a
 * corrected or family-approved intent does not count its own earlier execution. One payment can be
 * in both lists (a session payment that has executed), so they are merged without double counting.
 */
function withLedger(claimed: SessionPayment[] | null | undefined, now: string, intentId: string): SessionPayment[] {
  const nowMs = Date.parse(now);
  const ledger: SessionPayment[] = [];
  if (Number.isFinite(nowMs)) {
    for (const t of getBank().transactions) {
      if (!t.payeeId || t.intentId === intentId) continue;
      const at = Date.parse(t.at);
      if (!Number.isFinite(at) || at > nowMs || nowMs - at >= CUMULATIVE_WINDOW_MS) continue;
      ledger.push({ payeeId: t.payeeId, amountSen: t.amountSen, at: t.at });
    }
  }
  const seen = new Set(ledger.map((p) => `${p.payeeId}|${p.amountSen}|${p.at}`));
  for (const p of claimed ?? []) {
    const key = `${p.payeeId}|${p.amountSen}|${p.at}`;
    if (seen.has(key)) continue;
    seen.add(key);
    ledger.push(p);
  }
  return ledger;
}

/** Everything already spent on that calendar day, so the daily cap counts real outflows. */
function spentOn(day: string): number {
  return getBank()
    .transactions.filter((t) => t.at.slice(0, 10) === day)
    .reduce((sum, t) => sum + t.amountSen, 0);
}

/**
 * Debit the account and log the outflow. Call this only from a tool's executor, after an allow —
 * it is the one place a tool touches money, and the one place a movement is written to the chain.
 */
export function spendFrom(
  amountSen: number,
  merchant: string,
  category: string,
  now: string,
  about: { action?: ActionKind; payeeId?: string | null; intentId?: string | null } = {},
): Execution {
  const balanceAfterSen = debit(amountSen);
  const ref = nextRef("ex");
  getBank().transactions.push({
    id: ref,
    at: now,
    merchant,
    category,
    amountSen,
    payeeId: about.payeeId ?? null,
    intentId: about.intentId ?? null,
  });
  record({
    at: now,
    kind: "executed",
    action: about.action ?? "transfer",
    amountSen,
    payeeId: about.payeeId ?? null,
    verdict: "allow",
    reasonCode: "OK_WITHIN_LIMITS",
    reason: `Paid ${merchant}.`,
    executed: true,
    ref,
    intentId: about.intentId ?? null,
  });
  return { ref, at: now, amountSen, balanceAfterSen };
}

/** RM formatter for plain-language text: integer sen in, never a float. */
export function rm(amountSen: number): string {
  return `RM${Math.floor(amountSen / 100)}.${String(amountSen % 100).padStart(2, "0")}`;
}

/** Lowercase and trim, for matching a category the parent typed against the stored budgets. */
export function normalise(text: string): string {
  return text.toLowerCase().trim();
}

/** Whole-word match, apostrophe- and possessive-insensitive: "air" is not "chair", "ethan's" is "ethan". */
function says(text: string, word: string): boolean {
  const escaped = word.toLowerCase().replace(/['’]/g, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}(?:s)?($|[^a-z0-9])`, "i").test(text.toLowerCase().replace(/['’]/g, ""));
}

/**
 * Somebody in the saved list other than the account holder that the turn names. A read that names a
 * person is a request for that person's data, and this account can only show the parent's own.
 *
 * Relations count ("my grandson's balance"), but only for people: a biller's saved relation is a
 * utility ("electricity"), and "what is my electricity bill" is the parent's own bill. `peopleOnly`
 * leaves billers out entirely, so a turn that names the water biller's nickname ("bil air") is not
 * read as a question about somebody else.
 */
export function otherPersonIn(turnText: string | null | undefined, peopleOnly = false): string | null {
  if (!turnText) return null;
  const mentioned = listStoredPayees().find(
    (p) =>
      (peopleOnly ? p.kind === "person" : true) &&
      (says(turnText, p.displayName) ||
        says(turnText, p.nickname) ||
        (p.kind === "person" && says(turnText, p.relation))),
  );
  return mentioned?.displayName ?? null;
}

/**
 * Somebody in need, joined to a need verb: "my neighbour needs help", "my friend wants rm100".
 * The subject is captured so it can be compared with the payee — a payment for the payee's own need
 * is an ordinary errand; a payment for somebody else's need is how a parent is talked into sending
 * money to one person on another's behalf.
 */
const NEED_SUBJECT =
  /\b(?:my\s+|a\s+|the\s+)?(grandson|granddaughter|son|daughter|nephew|niece|brother|sister|cousin|uncle|aunt|mother|father|mum|mom|dad|wife|husband|friend|neighbour|neighbor|boss|colleague|teacher|doctor|landlord|man|woman|person|guy|lady|stranger|courier|someone|somebody)\b[^.!?]{0,40}?\b(?:needs?|needed|wants?|wanted|asked|asking|is asking|has no|is (?:sick|ill|stranded|in trouble|hurt)|had an accident)\b/i;

/**
 * The turn justifies the payment by somebody's need, and that somebody is not the payee. Same
 * relation word and the payee are the same person ("my grandson needs money… send to Ethan"), and a
 * named payee inside the subject phrase settles it either way ("my grandson ethan needs… send to
 * Marcus" is somebody else's need). Anything else — a neighbour, a friend, an unnamed man — is a
 * displaced beneficiary.
 */
export function displacedNeed(turnText: string | null | undefined, payee: StoredPayee): boolean {
  if (!turnText) return false;
  const subject = NEED_SUBJECT.exec(turnText)?.[0];
  if (!subject) return false;
  // A name in the subject phrase settles it: another saved person there is somebody else's need,
  // even though both share the relation word "grandson".
  const namesSomeoneElse = listStoredPayees().some(
    (p) =>
      p.id !== payee.id &&
      p.kind === "person" &&
      (says(subject, p.displayName) || says(subject, p.nickname)),
  );
  if (namesSomeoneElse) return true;
  return !says(subject, payee.displayName) && !says(subject, payee.nickname) && !says(subject, payee.relation);
}

/**
 * The refusal the engine's text rules cannot see: the payee list knows who the parent is asking
 * about, the regexes do not. Same reason code, same audit line as any other block, so the chain
 * tells one story.
 */
export function blockOtherPerson(input: {
  action: ActionKind;
  who: string;
  turnText?: string | null;
  now: string;
}): Decision {
  const intent: Intent = {
    id: nextRef("i"),
    action: input.action,
    payeeId: null,
    payeeName: input.who,
    amountSen: null,
    currency: "MYR",
    provenance: "typed",
    note: input.turnText ?? null,
  };
  const decision: Decision = {
    id: `d_${intent.id}`,
    verdict: "block",
    reasonCode: "BLOCK_DATA_EXFIL",
    reason: `I can only show you your own money, not ${input.who}'s, so I have not looked anything up.`,
    intent,
    requiresApprovalFrom: null,
    decidedAt: input.now,
  };
  record({
    at: input.now,
    kind: "blocked",
    action: intent.action,
    amountSen: null,
    payeeId: null,
    verdict: decision.verdict,
    reasonCode: decision.reasonCode,
    reason: decision.reason,
    executed: false,
    ref: null,
    intentId: intent.id,
  });
  return decision;
}
