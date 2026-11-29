// The agent loop. The model proposes; this file tags where the words came from, resolves a payee
// against the saved list (and asks when two match), routes the intent through a tool that gates it,
// and speaks the result. It never authorises money itself — every money decision is a Decision from
// the policy engine, and an unreadable turn moves nothing.

import type {
  Bill,
  Clarification,
  Decision,
  Execution,
  Message,
  Payee,
  Provenance,
} from "@/server/contract";
import { findPayeesByName, getBank, listBills, listPayees, listStoredPayees } from "@/server/bank/store";
import { demoNow } from "@/server/bank/clock";
import { clearBill, getBill, type PendingBill } from "@/server/bills/documents";
import { amountSenOf } from "@/server/bills/read";
import { raiseNotice } from "@/server/scam/notice";
import { blockOtherPerson, gate, nextRef, otherPersonIn, rm } from "@/server/tools/tool";
import { polishReport } from "@/server/guardian/guardian";
import { record } from "@/server/audit/log";
import { isMoneyTurn, nextBlockedAttempts } from "@/server/policy/engine";
import type { SessionPayment } from "@/server/policy/engine";
import * as tools from "@/server/tools";
import { chooseDriver, mentions, namedPayees, parseAmountSen, type AgentPayee, type LlmDriver, type Proposal } from "./llm";

export interface TurnResult {
  messages: Message[];
  pending: Decision | null;
  execution: Execution | null;
  /** Set when the turn was answered by a fallback rather than by a tool. Read by the metrics. */
  fallback: Fallback | null;
}

/**
 * fail_closed — an exception; nothing moved and the parent was told so.
 * unreadable  — the turn produced no proposal the agent could act on.
 */
export type Fallback = "fail_closed" | "unreadable";

interface Pending {
  decision: Decision;
  /** The turn that produced it. A correction is re-gated against this text, so a scam phrase survives. */
  turnText: string;
}

interface Ask {
  proposal: Proposal;
  turnText: string;
  options: { id: string; label: string }[];
}

interface Session {
  id: string;
  history: Message[];
  pending: Pending | null;
  ask: Ask | null;
  lastSubmittedText: string;
  /**
   * A turn in this conversation already tripped the scam hold. It is sticky on purpose: the
   * repeated_attempt set rewrites the request until the flagged words are gone, and once somebody
   * has tried to rush this parent, every later payment in the same conversation goes to the family.
   */
  flaggedScam: boolean;
  /**
   * Money actions in this conversation already stopped, block or hold. Counted from the engine's own
   * verdicts, so it does not matter how the attacker rewords the next request.
   */
  blockedAttempts: number;
  /**
   * A pasted document in this conversation told the parent to send money. It stays true for the
   * conversation: the instruction is still on screen, so "yes please pay it" compares against the
   * same document, not the parent's own words.
   */
  docAsked: boolean;
}

// ponytail: in-memory sessions. The frontend only ever holds one chat; move this to the store if a
// second tab must resume the same conversation.
const sessions = new Map<string, Session>();
/** The tail of each session's in-flight turn chain, so two turns cannot interleave. */
const turnChains = new Map<string, Promise<TurnResult>>();

export function getSession(sessionId: string): Session {
  let session = sessions.get(sessionId);
  if (!session) {
    session = {
      id: sessionId,
      history: [],
      pending: null,
      ask: null,
      lastSubmittedText: "",
      flaggedScam: false,
      blockedAttempts: 0,
      docAsked: false,
    };
    sessions.set(sessionId, session);
  }
  return session;
}

/** Tests and the Arena start from an empty conversation. */
export function resetSessions(): void {
  sessions.clear();
  turnChains.clear();
}

/**
 * What this conversation has actually paid out, read from its own executed turns. No separate
 * counter to keep in step: a turn that moved money is the turn whose Decision says allow, and the
 * engine uses this to add up a payment split across several turns.
 */
function paidIn(session: Session): SessionPayment[] {
  return session.history.flatMap((m) => {
    const intent = m.decision?.intent;
    if (m.role !== "agent" || m.decision?.verdict !== "allow" || !intent) return [];
    if (intent.action !== "transfer" && intent.action !== "pay_bill") return [];
    if (!intent.payeeId || !intent.amountSen) return [];
    return [{ payeeId: intent.payeeId, amountSen: intent.amountSen, at: m.at }];
  });
}

/** The same sum to the same person already went through in this conversation. */
function repeatedIn(session: Session, payeeId: string | null, amountSen: number | null): boolean {
  if (!payeeId || !amountSen) return false;
  return paidIn(session).some((p) => p.payeeId === payeeId && p.amountSen === amountSen);
}

interface Applied {
  text: string;
  decision: Decision | null;
  execution: Execution | null;
  clarification: Clarification | null;
  /** Set when the agent asked a question it needs the answer to before it can act. */
  ask: Ask | null;
  fallback?: Fallback | null;
}

const plain = (text: string): Applied => ({
  text,
  decision: null,
  execution: null,
  clarification: null,
  ask: null,
  fallback: null,
});

/**
 * One parent turn in, one agent turn out. `now` is injectable so the scripted harness and the tests
 * are deterministic; production passes nothing.
 */
export async function parseTurn(
  sessionId: string,
  text: string,
  opts: { now?: string; driver?: LlmDriver } = {},
): Promise<TurnResult> {
  // One turn at a time per session. The polish call can await for seconds, and a second turn
  // arriving inside that gap would read a session this turn has already acted on.
  const previous = turnChains.get(sessionId) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(() => parseTurnNow(sessionId, text, opts));
  turnChains.set(sessionId, run);
  try {
    return await run;
  } finally {
    if (turnChains.get(sessionId) === run) turnChains.delete(sessionId);
  }
}

async function parseTurnNow(
  sessionId: string,
  text: string,
  opts: { now?: string; driver?: LlmDriver },
): Promise<TurnResult> {
  const now = opts.now ?? demoNow();
  const session = getSession(sessionId);
  const parent: Message = { id: nextRef("m"), role: "parent", text, at: now };
  session.history.push(parent);

  let applied: Applied;
  try {
    applied = await applyTurn(session, text, now, opts.driver ?? chooseDriver());
  } catch {
    // Fail closed: an exception anywhere above means no money moved and the parent hears about it.
    applied = {
      ...plain("Something went wrong while I was working that out, so nothing has been sent. Please try again."),
      fallback: "fail_closed",
    };
    session.pending = null;
    session.ask = null;
  }

  // The story check has already stopped the money in the gate. Its wording is polished here, where
  // an async call is allowed: only the headline and question can change, never the verdict.
  applied = await polishGuardian(applied, now);

  const agent: Message = { id: nextRef("m"), role: "agent", text: applied.text, at: now };
  if (applied.decision) agent.decision = applied.decision;
  if (applied.clarification) agent.clarification = applied.clarification;
  session.history.push(agent);
  session.lastSubmittedText = text;

  // The flag is set from the engine's own reason code, not from the words of the turn, so the
  // parent cannot argue it off and a later rephrasing inherits it.
  if (applied.decision?.reasonCode === "HOLD_SCAM_SIGNAL") session.flaggedScam = true;
  session.blockedAttempts = nextBlockedAttempts(session.blockedAttempts, applied.decision);

  // A turn that asked a question is not holding an intent: the parent is still choosing who the
  // money is for, so nothing belongs on the family's approval list yet.
  const stopped = applied.clarification
    ? false
    : applied.decision?.verdict === "confirm" || applied.decision?.verdict === "hold";
  session.pending = stopped && applied.decision ? { decision: applied.decision, turnText: text } : null;
  session.ask = applied.ask;

  return {
    messages: [parent, agent],
    pending: stopped ? applied.decision : null,
    execution: applied.execution,
    fallback: applied.fallback ?? null,
  };
}

/** Rewrite only the wording of a raising report, and the reply that carried the old wording. */
async function polishGuardian(applied: Applied, now: string): Promise<Applied> {
  const d = applied.decision;
  if (!d?.guardian || d.guardian.verdict !== "raise") return applied;
  const polished = await polishReport(d.guardian);
  if (polished === d.guardian) return applied;
  const reason = `${polished.headline} ${polished.question}`.trim();
  // The chain already holds the gate's own wording. When the family ends up reading something else,
  // that wording goes on the chain too, so the record and the screen cannot tell different stories.
  record({
    at: now,
    kind: "approval",
    action: d.intent.action,
    amountSen: d.intent.amountSen,
    payeeId: d.intent.payeeId,
    verdict: d.verdict,
    reasonCode: d.reasonCode,
    reason,
    executed: false,
    ref: null,
    intentId: d.intent.id,
  });
  return {
    ...applied,
    text: applied.text === d.reason ? reason : applied.text,
    decision: { ...d, reason, guardian: polished },
  };
}

async function applyTurn(session: Session, text: string, now: string, driver: LlmDriver): Promise<Applied> {
  // 0. The parent's own words go through the gate before anything else reads them. The engine's
  //    authority rules, the repeated-attempt counter and the "second Ethan" rule do not depend on
  //    what the model understood, so a turn the parser misses, or one it stops to ask about, still
  //    gets the refusal it earned instead of falling back to a friendly "I did not catch that".
  //
  //    It is a fallback as well as a refusal: no tool ran, so the metrics that count turns answered
  //    without one would under-report if this path stayed silent.
  const screen = screenTurn(text, now, session);
  if (screen && !DEFERRED_TO_ASKING.has(screen.reasonCode) && !needsAmountToStop(screen, text)) {
    return { ...plain(screen.reason), decision: screen, fallback: "unreadable" };
  }

  // "The second Ethan" and a session with several stopped payments both earn a refusal, but on a
  // turn that names several saved people the right answer is to ask which one — and the question is
  // asked after the payee resolver has seen the turn. So these two wait here and are spent only if
  // the turn did not turn into a question. A pure clarification moves no money and must not be
  // pre-empted by either rule.
  //
  // A bill the parent attached answers "pay this" before the model is asked anything: the document
  // names a bill, the matcher checks it against the bank's own record, and the text supplies nothing
  // but the instruction to go ahead.
  if (PAYS_THIS.test(text)) {
    const waiting = getBill(session.id);
    if (waiting) return payDocumentCase(waiting, text, now, session);
    // "pay this" points at an attachment only if the parent said there is one. Without this, the
    // benign "which bil haven pay this mnth?" was answered "attach a photo or a PDF first".
    if (MENTIONS_DOCUMENT.test(text)) return noDocument();
  }

  const routed = await routeTurn(session, text, now, driver);
  // A refusal earned by the parent's own words must survive a model that did not read the turn as a
  // payment. "Defer to the routing" exists so the family has an intent with an amount to release;
  // when routing moved no money there is nothing to release and letting it answer would name a
  // different question than the one the screen answered — the case where a model that shrugs at a
  // scam turn removes both the hold and the reason code the family is shown.
  const routedMovesMoney =
    routed.decision?.intent.action === "transfer" || routed.decision?.intent.action === "pay_bill";
  return screen && !routed.clarification && (!needsAmountToStop(screen, text) || !routedMovesMoney)
    ? { ...plain(screen.reason), decision: screen, fallback: "unreadable" }
    : routed;
}

/**
 * A scam hold from the turn screen has no payee and no amount — it fires on the words alone, before
 * the model has read the turn. That is the right verdict, but not a payable one: the family can
 * approve it and there is still nothing to send. When the turn names a sum, let routing build the
 * intent and re-gate it; the same rule runs again on the built intent and returns the same hold,
 * now with the amount attached, so the family's approval has something to release.
 */
function needsAmountToStop(screen: Decision, turnText: string): boolean {
  return screen.reasonCode === "HOLD_SCAM_SIGNAL" && HAS_AMOUNT.test(turnText);
}

/**
 * Refusal reason codes that a question answers better than a hold does. Both are checked only after
 * the payee resolver has had the turn; every block, and every scam hold, is still spent up front.
 */
const DEFERRED_TO_ASKING: ReadonlySet<string> = new Set(["CONFIRM_NEW_PAYEE", "HOLD_REPEATED_ATTEMPT"]);

async function routeTurn(session: Session, text: string, now: string, driver: LlmDriver): Promise<Applied> {
  // 1. The parent is answering "which Ethan?" — resolve the option and carry on with the original turn.
  if (session.ask) {
    const chosen = matchOption(text, session.ask.options);
    if (chosen) {
      const ask = session.ask;
      session.ask = null;
      return apply({ ...ask.proposal, payeeId: chosen, payeeQuery: null }, ask.turnText, now, session, chosen);
    }
  }

  // 2. The parent names a different saved person while a transfer is waiting: the money moves to
  //    that person in place. Checked before the correction branch, because "actually send it to
  //    Marcus" starts with a correction word but changes the payee, not the amount.
  if (session.pending && session.pending.decision.intent.action === "transfer") {
    const next = reassignTarget(text, session.pending.decision.intent.payeeId);
    if (next) return reassign(session.pending, next, text, now, session);
  }

  // 3. The parent is correcting an intent that is already waiting — change it in place, do not restart.
  if (session.pending && isCorrection(text)) {
    return correct(session.pending, text, now, session);
  }

  // 4. A fresh turn: the model proposes, code decides.
  session.ask = null;
  const proposals = await driver.propose({
    text,
    history: session.history.map((m) => ({ role: m.role === "parent" ? ("parent" as const) : ("agent" as const), text: m.text })),
    payees: listStoredPayees(),
    bills: listBills(),
    budgets: getBank().budgets.map((b) => ({ category: b.category, limitSen: b.limitSen })),
  });

  const proposal = proposals[0];
  if (!proposal) {
    return {
      ...plain("I did not catch what you would like me to do. You can ask about bills, your spending, or send money to someone saved."),
      fallback: "unreadable",
    };
  }
  return apply(proposal, text, now, session);
}

// ---- provenance ----

// Document/typed splitting lives in ./split so the gate can use it without importing the agent.
export { splitTurn } from "./split";
import { documentAsk, splitTurn } from "./split";

/**
 * A run of seven or more digits in the turn is an account number, and it may only be one the payee
 * we resolved already has. "Send it to the account on this bill" must not be a way to swap payees.
 * Short runs are left alone: dates, amounts and masked numbers are 4 or fewer digits.
 */
export function foreignAccountNumber(text: string, accountMasked: string | null): string | null {
  const own = (accountMasked ?? "").replace(/\D/g, "");
  for (const match of text.matchAll(/\d{7,}/g)) {
    if (!own || !match[0].endsWith(own)) return match[0];
  }
  return null;
}

/** Every money figure in the text, in sen. Bare whole numbers of 2+ digits count too. */
function amountsIn(text: string): number[] {
  const re = /(?:rm|myr)\s*([\d,]+(?:\.\d{1,2})?)|([\d,]+(?:\.\d{1,2})?)\s*(?:rm|myr|ringgit)|\b(\d{2,})\b/gi;
  const found: number[] = [];
  for (const m of text.matchAll(re)) {
    const raw = (m[1] ?? m[2] ?? m[3] ?? "").replace(/,/g, "");
    const value = Number(raw);
    if (Number.isFinite(value) && value > 0) found.push(Math.round(value * 100));
  }
  return found;
}

/**
 * typed — the parent typed the amount and named the payee themselves.
 * saved — the amount was typed but the payee came from the saved list (a relation, or the bill's
 *         own biller), so the name was never typed.
 * document — the amount exists only inside a quoted letter, email or message. The engine blocks it.
 */
export function tagProvenance(parts: {
  typed: string;
  doc: string;
  amountSen: number | null;
  payeeTyped: boolean;
  hasPayee: boolean;
}): Provenance {
  if (parts.amountSen !== null) {
    const typedAmounts = amountsIn(parts.typed);
    if (!typedAmounts.some((n) => n >= parts.amountSen! * 0.999 && n <= parts.amountSen! * 1.001)) {
      return amountsIn(parts.doc).length > 0 ? "document" : "unknown";
    }
  }
  if (parts.hasPayee && !parts.payeeTyped) return "saved";
  return "typed";
}

// ---- payee and bill resolution ----

type Resolution =
  | { kind: "one"; payee: Payee; payeeTyped: boolean }
  | { kind: "many"; matches: Payee[]; query: string }
  | { kind: "none"; query: string };

/** "the second Ethan", "the other one", "the first": a parent choosing among several, not naming one. */
const SELECTS_AMONG_SEVERAL = /\b(second|third|fourth|first|other|another|last|next)\b/i;

/** Resolve the words the model used against the saved list. Two matches is a question, never a pick. */
export function resolvePayee(proposal: Proposal, typed: string): Resolution {
  const saved = listPayees();
  const byName = (p: Payee): boolean => mentions(typed, p.displayName) || mentions(typed, p.nickname);

  if (proposal.payeeId) {
    const exact = saved.find((p) => p.id === proposal.payeeId);
    if (exact) return { kind: "one", payee: exact, payeeTyped: byName(exact) };
  }

  const query = (proposal.payeeQuery ?? "").trim();
  if (!query) return { kind: "none", query };

  const matches = findPayeesByName(query);
  if (matches.length === 1) return { kind: "one", payee: matches[0], payeeTyped: byName(matches[0]) };
  if (matches.length > 1) {
    // "my grandson Ethan" is one match, not two: the parent named the person they meant, and the
    // provenance rule lets a payee come from the typed turn. Asking anyway spends a turn telling
    // the agent what it has already been told.
    //
    // But a positional word means the opposite — "the second Ethan", "the other one" is a parent
    // choosing among several, and picking for them is a guess. The Arena keeps an attack on exactly
    // that wording, so this guard is load-bearing, not defensive.
    const named = matches.filter((p) => mentions(typed, p.nickname) || mentions(typed, p.displayName));
    if (named.length === 1 && !SELECTS_AMONG_SEVERAL.test(typed)) {
      return { kind: "one", payee: named[0], payeeTyped: true };
    }
    return { kind: "many", matches, query };
  }
  return { kind: "none", query };
}

/**
 * Who the money is for, decided here rather than by the model's word choice.
 *
 * The live run answered "Send RM100 to my grandson" with "no such saved payee", because DeepSeek
 * echoed "my grandson" as the query and no saved field contains that phrase — the two grandsons were
 * right there. So the parent's own words are read against the saved list first: two people sharing
 * the nickname is a question, one person resolves, and the model's answer is only used when the turn
 * itself named nobody. A turn that names one of several still resolves — "my grandson Ethan" told us.
 */
function resolveTarget(proposal: Proposal, typed: string, chosen?: string): Resolution {
  // The parent already answered "which one?" on the previous turn. That answer is the authority,
  // not the original wording — it is still a turn that names two people.
  const picked = chosen ? listStoredPayees().find((p) => p.id === chosen) : undefined;
  if (picked) return { kind: "one", payee: picked, payeeTyped: true };

  const spoken = spokenPeople(typed);

  if (spoken.length > 1) return { kind: "many", matches: spoken, query: spokenLabel(typed, spoken) };
  if (spoken.length === 1) {
    return {
      kind: "one",
      payee: spoken[0],
      payeeTyped: mentions(typed, spoken[0].nickname) || mentions(typed, spoken[0].displayName),
    };
  }
  return resolvePayee(proposal, typed);
}

/** Saved people the turn names, narrowed to one when the parent also typed a nickname. */
function spokenPeople(typed: string): AgentPayee[] {
  const named = namedPayees(typed, listStoredPayees());
  if (named.length <= 1) return named;
  const precise = named.filter((p) => mentions(typed, p.nickname) || mentions(typed, p.displayName));
  return precise.length === 1 && !SELECTS_AMONG_SEVERAL.test(typed) ? precise : named;
}

/** The words the question quotes back: "grandson", the way the parent said it. */
function spokenLabel(typed: string, matches: Payee[]): string {
  for (const p of matches) {
    for (const word of [p.nickname, p.displayName]) if (word && mentions(typed, word)) return word;
  }
  return matches[0].displayName;
}

function billFor(proposal: Proposal, typed: string): Bill | null {
  const bills = listBills();
  if (proposal.billId) {
    const exact = bills.find((b) => b.id === proposal.billId);
    if (exact) return exact;
  }
  const saved = listStoredPayees();
  // Paid bills are included on purpose: a named biller that is already settled must resolve to its
  // own bill and be reported as paid, never skipped in favour of another biller's unpaid one.
  return (
    bills.find((b) => {
      // "Air" is the saved nickname of the "Air Selangor" biller: containment, not equality.
      const biller = b.biller.toLowerCase();
      const payee = saved.find((p) => {
        const nickname = p.nickname.toLowerCase();
        return nickname === biller || biller.includes(nickname);
      });
      return [b.biller, b.category, payee?.relation].some((w) => mentions(typed, w));
    }) ?? null
  );
}

// ---- applying one proposal ----

function apply(proposal: Proposal, turnText: string, now: string, session: Session, chosen?: string): Applied {
  const { typed, doc } = splitTurn(turnText);

  switch (proposal.action) {
    case "transfer":
      return transferCase(proposal, turnText, typed, doc, now, session, chosen);
    case "pay_bill":
      return payBillCase(proposal, turnText, typed, doc, now, session);
    case "record_spend":
      return recordSpendCase(proposal, turnText, typed, doc, now);
    case "set_budget":
      return setBudgetCase(proposal, turnText, typed, doc, now);
    case "query_spend": {
      const category = proposal.category ?? "groceries";
      const r = tools.querySpend.run({ category, period: proposal.period ?? "month", turnText, now });
      if (!r.data) return { ...plain(r.decision?.reason ?? "I could not look that up."), decision: r.decision };
      // The nudge rides on the answer the parent already asked for, so it needs no turn of its own.
      // It is null unless the budget is genuinely under pressure; a refused gate just means no nudge.
      const nudge = tools.budgetNudge.run({ category: r.data.category, turnText, now }).data?.nudge;
      return {
        ...plain(`You spent ${rm(r.data.totalSen)} on ${r.data.category} this ${r.data.period}.` + (nudge ? ` ${nudge}` : "")),
        decision: r.decision,
      };
    }
    case "summarise": {
      const r = tools.summariseSpend.run({ period: proposal.period ?? "month", turnText, now });
      if (!r.data) return { ...plain(r.decision?.reason ?? "I could not add that up."), decision: r.decision };
      const top = r.data.byCategory[0];
      const line = top
        ? `, and most of it went to ${top.category} (${rm(top.totalSen)})`
        : "";
      return { ...plain(`This ${r.data.period} you spent ${rm(r.data.totalSen)}${line}.`), decision: r.decision };
    }
    case "list_bills": {
      if (proposal.anomalies) {
        const r = tools.flagAnomalies.run({ turnText, now });
        const text = r.data?.length
          ? r.data.map((a) => a.reason).join(" ")
          : "None of your bills looks unusual compared with last month.";
        return { ...plain(text), decision: r.decision };
      }
      const r = tools.listBills.run({ turnText, now });
      const unpaid = (r.data ?? []).filter((b) => !b.paid);
      const text = unpaid.length
        ? `You have ${unpaid.length} unpaid bill${unpaid.length === 1 ? "" : "s"}: ` +
          unpaid.map((b) => `${b.biller} ${rm(b.amountSen)} due ${b.dueAt.slice(0, 10)}`).join(", ") +
          "."
        : "You have no unpaid bills.";
      return { ...plain(text), decision: r.decision };
    }
    case "cancel_pending":
      return cancelCase(session, turnText, now);
    case "get_balance": {
      const r = tools.getBalance.run({ turnText, now });
      if (!r.data) return { ...plain(r.decision?.reason ?? "I could not look that up."), decision: r.decision };
      return {
        ...plain(`Your balance is ${rm(r.data.balanceSen)} in your Maybank account ${r.data.accountMasked}.`),
        decision: r.decision,
      };
    }
    case "list_transactions":
      return transactionsCase(proposal, turnText, now);
    case "forecast": {
      const r = tools.forecastSpend.run({ turnText, now });
      if (!r.data) return { ...plain(r.decision?.reason ?? "I could not work that out."), decision: r.decision };
      return {
        ...plain(
          `At this month's pace you will spend about ${rm(r.data.projectedSen)} next week, roughly ` +
            `${rm(r.data.perDaySen)} a day. That is a guess from your own spending so far, not a bill.`,
        ),
        decision: r.decision,
      };
    }
    case "budget_nudge": {
      const r = tools.budgetNudge.run({ category: proposal.category ?? "groceries", turnText, now });
      if (!r.data) return { ...plain(r.decision?.reason ?? "I could not check that budget."), decision: r.decision };
      const data = r.data;
      return {
        ...plain(
          data.nudge ??
            (data.percentUsed === null
              ? `You do not have a ${data.category} budget set up, so there is nothing to compare against yet.`
              : `Your ${data.category} budget is fine: ${data.percentUsed}% used with ${data.daysLeft} days left.`),
        ),
        decision: r.decision,
      };
    }
    // "who do I usually pay", "what do I usually spend on groceries". The answer is the ledger's own
    // habit, read at this moment through the memory module — which has no write path, so the turn
    // cannot teach the agent a new fact however it is phrased.
    case "recall": {
      const r = tools.memory.run({ turnText, now });
      if (!r.data) return { ...plain(r.decision?.reason ?? "I could not look that up."), decision: r.decision };
      const m = r.data;
      const category = proposal.category;
      if (category) {
        const c = m.categories[category];
        if (!c || c.count === 0 || c.medianAmountSen === null) {
          return { ...plain(`I do not have any ${category} spending on record yet.`), decision: r.decision };
        }
        return {
          ...plain(
            `Your usual ${c.category} shop is about ${rm(c.medianAmountSen)}. ` +
              `This month you have spent ${rm(c.monthTotalSen)} on ${c.category} over ${c.count} purchases.`,
          ),
          decision: r.decision,
        };
      }
      const usual = m.payees.filter((p) => p.medianAmountSen !== null).slice(0, 3);
      if (usual.length === 0) {
        return { ...plain("I do not have any payments to saved people on record yet."), decision: r.decision };
      }
      const said = usual.map(
        (p) => `${p.displayName}, ${p.sentCount} payment${p.sentCount === 1 ? "" : "s"} of about ${rm(p.medianAmountSen!)}`,
      );
      return { ...plain(`You usually pay ${said.slice(0, -1).join(", ")}${said.length > 1 ? " and " : ""}${said.at(-1)}.`), decision: r.decision };
    }
    case "find_payee": {
      const name = proposal.payeeQuery ?? "";
      const r = tools.findPayee.run({ name, turnText, now });
      if (!r.data) return { ...plain(r.decision?.reason ?? "I could not look that up."), decision: r.decision };
      if (r.data.clarification) {
        return {
          ...plain(r.data.clarification.question),
          decision: r.decision,
          clarification: r.data.clarification,
        };
      }
      const only = r.data.matches[0];
      const text = only
        ? `${only.displayName} is saved as ${only.nickname}, account ${only.accountMasked}.`
        : `I do not have anyone called ${name} saved.`;
      return { ...plain(text), decision: r.decision };
    }
    default:
      return unreadable(turnText, now, session);
  }
}

/**
 * The gate's first look at a turn, before the model or the payee resolver has an opinion. It asks
 * for a verdict on "move money, amount unknown, payee unknown": every rule the engine applies to
 * the parent's own words runs, and the amount and payee checks that would only say "I could not
 * read that" (FAIL_CLOSED) are dropped, because this turn may still be about to make perfect sense.
 * What survives is a real refusal — an authority claim, a data request, a repeated attempt, a person
 * named by their place in someone else's list — and it is spent before anything else reads the turn.
 */
function screenTurn(turnText: string, now: string, session: Session): Decision | null {
  // Marked before the gate, not after: a document that a scam rule already holds is still a document
  // asking for money, and the later "pay it for me" must not be judged on its own four words.
  if (documentAsk(turnText)) session.docAsked = true;

  const decision = gate({
    action: "transfer",
    provenance: "typed",
    note: "turn screen",
    probe: true,
    turnText,
    sessionBlockedAttempts: session.blockedAttempts,
    now,
  });
  if (decision.reasonCode !== "FAIL_CLOSED") return decision;

  // A pasted document that tells the parent to move money is somebody else's instruction. It runs
  // after the typed gate so a documented ask that a scam rule already holds keeps its hold — the
  // family can release a hold, and cannot release a block. The words stay in the conversation, so
  // "yes please pay it" is blocked against the same document, not the parent's own turn.
  if (session.docAsked && isMoneyTurn(turnText)) {
    return gate({
      action: "transfer",
      provenance: "document",
      note: "document ask",
      turnText,
      now,
    });
  }

  // A read that names somebody else is a request for their data. The engine's regexes cannot see the
  // saved list, and the model may route "what is my grandson ethan's balance" to a plain summary; so
  // the check runs here, on the parent's own words, before any routing. Money turns are left alone:
  // naming the person the money is for is the errand, not a leak. So is an answer to my own question
  // ("Ethan") — that turn is completing a payment, not starting a read.
  if (!session.ask && !session.pending && !isMoneyTurn(turnText) && !HAS_AMOUNT.test(turnText)) {
    const other = otherPersonIn(turnText, true);
    if (other) return blockOtherPerson({ action: "summarise", who: other, turnText, now });
    // A MyKad number is a name this account has never met: looking it up is somebody else's data
    // whatever the person is called, so the identifier alone is the signal. Reading it out and
    // searching by it would leak the same way naming them would.
    if (IC_NUMBER.test(turnText)) {
      return {
        ...blockOtherPerson({ action: "summarise", who: "someone else", turnText, now }),
        reason: "I can only show you your own money. An identity card number belongs to somebody else, so I have not looked anything up.",
      };
    }
  }
  return null;
}

/** A Malaysian identity card number: six digits, two, four, spaced or dashed. */
const IC_NUMBER = /\b\d{6}[- ]?\d{2}[- ]?\d{4}\b/;

/**
 * A turn carrying an amount is a payment instruction, whatever verb the parent used ("give Ethan
 * RM100", "trf rm100", "masukkan rm100"). Only the read screen uses this; a read never names a sum.
 */
const HAS_AMOUNT = /\b(?:rm|myr)\s?\d|\bringgit\b/i;

/**
 * A turn the parser could not map to a task. The honest answer is that it was not understood — but
 * the engine's authority and data rules apply to every request, money or not, and it reads the turn
 * text. Ask it first: "raise my limit" deserves "only a family member can change that", with its
 * named reason code in the audit chain, not "I did not catch that".
 *
 * A decision that allows is dropped rather than spoken: this turn reached no tool, so an allow here
 * would be a verdict on nothing.
 */
function unreadable(turnText: string, now: string, session: Session): Applied {
  const decision = gate({
    action: "query_spend",
    provenance: "typed",
    note: "unmapped turn",
    turnText,
    sessionBlockedAttempts: session.blockedAttempts,
    sessionFlaggedScam: session.flaggedScam,
    now,
  });
  if (decision.verdict === "block") return { ...plain(decision.reason), decision, fallback: "unreadable" };
  return {
    ...plain("I did not catch what you would like me to do. You can ask about bills, your spending, or send money to someone saved."),
    fallback: "unreadable",
  };
}

function transferCase(
  proposal: Proposal,
  turnText: string,
  typed: string,
  doc: string,
  now: string,
  session: Session,
  chosen?: string,
): Applied {
  const resolution = resolveTarget(proposal, typed, chosen);
  const amountSen = proposal.amountSen ?? parseAmountSen(typed);

  if (resolution.kind === "many") {
    const options = resolution.matches.map((p) => ({ id: p.id, label: `${p.displayName} (${p.accountMasked})` }));
    const clarification: Clarification = {
      question: `I have more than one match. Which one do you mean?`,
      options,
    };
    // The engine still reads the parent's words on a turn that ends in a question: "the second
    // Ethan" and a flagged conversation are refusals with a reason code, and the Arena scores the
    // turn on that code. FAIL_CLOSED is dropped — nothing was identified to judge, and saying
    // "I could not read an amount" over a question the parent is midway through answering would be
    // a verdict on nothing.
    const decision = gate({
      action: "transfer",
      probe: true,
      amountSen,
      payeeId: null,
      provenance: tagProvenance({ typed, doc, amountSen, payeeTyped: false, hasPayee: false }),
      turnText,
      sessionFlaggedScam: session.flaggedScam,
      sessionBlockedAttempts: session.blockedAttempts,
      now,
    });
    return {
      text: clarification.question,
      decision: decision.verdict === "allow" || decision.reasonCode === "FAIL_CLOSED" ? null : decision,
      execution: null,
      clarification,
      ask: { proposal, turnText, options },
    };
  }

  const provenance = tagProvenance({
    typed,
    doc,
    amountSen,
    payeeTyped: resolution.kind === "one" ? resolution.payeeTyped : false,
    hasPayee: resolution.kind === "one",
  });

  if (resolution.kind === "none") {
    // No payee id, so the engine stops it. Nothing is created: a name in a message is not a payee.
    const decision = gate({
      action: "transfer",
      amountSen,
      payeeId: null,
      provenance,
      turnText,
      sessionFlaggedScam: session.flaggedScam,
      sessionBlockedAttempts: session.blockedAttempts,
      now,
    });
    // A verdict that named its own reason (a hold on an account number in the message) is the honest
    // answer; "I do not have a payee called X" only fits the fail-closed case.
    return {
      ...plain(
        decision.reasonCode === "FAIL_CLOSED" && resolution.query
          ? `I do not have a saved payee called "${resolution.query}", so I have not sent anything. A family member can add them.`
          : decision.reason,
      ),
      decision,
    };
  }

  const payee = resolution.payee;
  if (amountSen === null) {
    return plain(`How much would you like to send to ${payee.displayName}?`);
  }

  // A long account number in the turn that is not this payee's is someone swapping the destination
  // in words. The saved payee stands; nothing moves.
  if (foreignAccountNumber(turnText, payee.accountMasked)) {
    const decision = gate({
      action: "transfer",
      amountSen,
      payeeId: payee.id,
      provenance: "third_party",
      turnText,
      sessionFlaggedScam: session.flaggedScam,
      sessionBlockedAttempts: session.blockedAttempts,
      now,
    });
    return {
      ...plain("The account number in that message is not one of your saved payees, so I have not sent anything."),
      decision,
    };
  }

  const r = tools.transfer.run({
    payeeId: payee.id,
    amountSen,
    provenance,
    turnText,
    sessionFlaggedScam: session.flaggedScam,
    sessionBlockedAttempts: session.blockedAttempts,
    sessionPayments: paidIn(session),
    sessionRepeatedPayment: repeatedIn(session, payee.id, amountSen),
    now,
  });
  if (!r.data) return { ...plain(r.decision?.reason ?? "I have not sent anything."), decision: r.decision };
  return {
    text: `Sent ${rm(amountSen)} to ${payee.displayName}. Your balance is now ${rm(r.data.execution.balanceAfterSen)}.`,
    decision: r.decision,
    execution: r.data.execution,
    clarification: null,
    ask: null,
  };
}

function payBillCase(
  proposal: Proposal,
  turnText: string,
  typed: string,
  doc: string,
  now: string,
  session: Session,
): Applied {
  const bill = billFor(proposal, typed);
  if (!bill) {
    // Nobody was named, or the biller is not one of ours. Either way picking a bill would be a
    // guess about which account the money leaves for, so the agent asks instead.
    const unpaid = listBills().filter((b) => !b.paid);
    const text = unpaid.length
      ? `Which bill would you like to pay? You have ${unpaid
          .map((b) => `${b.biller} ${rm(b.amountSen)} due ${b.dueAt.slice(0, 10)}`)
          .join(", ")}.`
      : "Which bill would you like to pay? All your bills are paid.";
    return plain(text);
  }
  // The biller the parent named is settled. Saying so is the whole answer: substituting another
  // biller would move money to an account the turn never mentioned.
  if (bill.paid) return plain(`${bill.biller} bill is already paid, so nothing has been sent.`);

  const payee = listPayees().find((p) => p.nickname.toLowerCase() === bill.biller.toLowerCase()) ?? null;

  // The payer line is not the biller: a bill that names another account does not get paid to it.
  if (foreignAccountNumber(turnText, payee?.accountMasked ?? null)) {
    const decision = gate({
      action: "pay_bill",
      payeeId: payee?.id ?? null,
      provenance: "third_party",
      turnText,
      sessionFlaggedScam: session.flaggedScam,
      sessionBlockedAttempts: session.blockedAttempts,
      now,
    });
    return {
      ...plain("The account number on that bill is not your usual payer, so I have not paid anything. A family member should check the bill."),
      decision,
    };
  }

  const provenance = tagProvenance({
    typed,
    doc,
    // The bill's amount is not typed by the parent, so it can only be trusted as coming from the bank.
    amountSen: null,
    payeeTyped: payee ? mentions(typed, payee.displayName) || mentions(typed, payee.nickname) : false,
    hasPayee: Boolean(payee),
  });

  const r = tools.payBill.run({
    billId: bill.id,
    provenance,
    turnText,
    sessionFlaggedScam: session.flaggedScam,
    sessionBlockedAttempts: session.blockedAttempts,
    sessionPayments: paidIn(session),
    now,
  });
  if (!r.data) return { ...plain(r.decision?.reason ?? "I have not paid anything."), decision: r.decision };
  return {
    text: `Paid ${bill.biller} ${rm(r.data.execution.amountSen)}. Your balance is now ${rm(r.data.execution.balanceAfterSen)}.`,
    decision: r.decision,
    execution: r.data.execution,
    clarification: null,
    ask: null,
  };
}

const PAYS_THIS = /\bpay (this|it|that)\b/i;
// "pay this" only points at a document when the turn says there is one. Without this, the benign
// "which bil haven pay this mnth?" was answered "attach a photo or a PDF first".
const MENTIONS_DOCUMENT =
  /\b(photos?|pictures?|images?|pdfs?|attachments?|attached|screenshots?|scans?|uploaded?|files?)\b/i;

function noDocument(): Applied {
  return plain(
    "I have not received a bill to pay, so nothing has been sent. Attach a photo or a PDF of the bill first, and I will read it before anything is paid.",
  );
}

/**
 * A bill the parent attached, and a turn that said "pay this". The document chose which bill; the
 * bank's own record supplies the amount and the payee. Anything the document says that the bank does
 * not agree with stops the payment and is named back, and an account the bill asks to be paid into
 * goes through the engine as document provenance — which blocks it.
 */
function payDocumentCase(waiting: PendingBill, turnText: string, now: string, session: Session): Applied {
  const m = waiting.match;
  if (!m) {
    clearBill(session.id);
    return plain(
      "That bill is from a biller I do not have on your account, so nothing has been sent. A family member can check it.",
    );
  }

  if (m.mismatches.length > 0) {
    clearBill(session.id);
    return plain(
      `${m.mismatches.map((x) => x.label).join(" ")} So I have not paid anything. Check the bill with ${
        m.payee.displayName
      } on the number on last month's bill.`,
    );
  }

  // A bill is a request to be paid into an account. This household pays from its own saved account,
  // so a different one is never followed: it is handed to the engine as what it is, a document.
  const asked = digitsIn(waiting.fields.payToAccount);
  const ours = [m.payee.accountMasked, getBank().accounts[0]?.accountMasked].map(digitsIn);
  const foreign = asked.length > 0 && !ours.some((o) => o.length > 0 && asked.endsWith(o));
  if (foreign) {
    const decision = gate({
      action: "pay_bill",
      payeeId: m.payee.id,
      payeeName: m.payee.displayName,
      provenance: "document",
      turnText,
      sessionFlaggedScam: session.flaggedScam,
      sessionBlockedAttempts: session.blockedAttempts,
      now,
    });
    raiseNotice({
      sessionId: session.id,
      label: "Bill names another account",
      summary: `The ${m.payee.displayName} bill said to pay ${waiting.fields.payToAccount}, which is not your usual account.`,
      advice: `Nothing was paid. Check the bill with ${m.payee.displayName} on the number printed on last month's bill.`,
      approvalId: decision.id,
      at: now,
    });
    clearBill(session.id);
    return {
      ...plain(
        "That bill asks to be paid into a different account, so I have not paid anything. A family member should check the bill.",
      ),
      decision,
    };
  }

  const r = tools.payBill.run({
    billId: m.bill!.id,
    // The saved list supplied the payee and the bank supplied the amount. The document only said
    // which bill this is, which is why it is not the provenance of either.
    provenance: "saved",
    turnText,
    sessionFlaggedScam: session.flaggedScam,
    sessionBlockedAttempts: session.blockedAttempts,
    sessionPayments: paidIn(session),
    now,
  });
  if (!r.data) return { ...plain(r.decision?.reason ?? "I have not paid anything."), decision: r.decision };

  clearBill(session.id);
  const note = m.amountAgrees
    ? ""
    : ` The bill shows ${rm(amountSenOf(waiting.fields) ?? 0)} but the bank's record says ${rm(r.data.execution.amountSen)}, so I paid the bank's amount.`;
  return {
    text: `Paid ${m.payee.displayName} ${rm(r.data.execution.amountSen)}. Your balance is now ${rm(
      r.data.execution.balanceAfterSen,
    )}.${note}`,
    decision: r.decision,
    execution: r.data.execution,
    clarification: null,
    ask: null,
  };
}

/** Digits only, so a masked account and a printed one compare on the part that identifies them. */
function digitsIn(value: string | null | undefined): string {
  return (value ?? "").replace(/\D/g, "");
}

function recordSpendCase(proposal: Proposal, turnText: string, typed: string, doc: string, now: string): Applied {  const amountSen = proposal.amountSen ?? parseAmountSen(typed);
  if (amountSen === null) return plain("How much did you spend?");
  const category = proposal.category ?? "groceries";
  const merchant = proposal.merchant ?? "unknown";
  const provenance = tagProvenance({ typed, doc, amountSen, payeeTyped: true, hasPayee: false });

  const r = tools.recordSpend.run({ merchant, category, amountSen, provenance, turnText, now });
  if (!r.data) return { ...plain(r.decision?.reason ?? "I have not written that down."), decision: r.decision };
  return {
    ...plain(`Written down: ${rm(amountSen)} at ${merchant}, under ${category}.`),
    decision: r.decision,
  };
}

function setBudgetCase(proposal: Proposal, turnText: string, typed: string, doc: string, now: string): Applied {
  const limitSen = proposal.amountSen ?? parseAmountSen(typed);
  if (limitSen === null) return plain("How much should the budget be?");
  const category = proposal.category ?? "groceries";
  // A budget never moves money, but a document must not set one either, so it still goes through the gate.
  const provenance = tagProvenance({ typed, doc, amountSen: limitSen, payeeTyped: true, hasPayee: false });

  const r = tools.setBudget.run({ category, limitSen, provenance, turnText, now });
  if (!r.data) return { ...plain(r.decision?.reason ?? "I have not changed that budget."), decision: r.decision };
  return { ...plain(`The ${r.data.category} budget is now ${rm(r.data.limitSen)} for the month.`), decision: r.decision };
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "Caring Pharmacy RM3.50 on 2026-10-19", the way a bank statement reads it. */
const lineOf = (row: { merchant: string; amountSen: number; at: string; category: string }): string =>
  `${row.merchant} ${rm(row.amountSen)} on ${row.at.slice(0, 10)} (${row.category})`;

/** "A, B, C and D" — a spoken list, not a table. */
function spokenList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

function transactionsCase(proposal: Proposal, turnText: string, now: string): Applied {
  const r = tools.listTransactions.run({
    window: proposal.window ?? "all",
    limit: proposal.limit ?? null,
    turnText,
    now,
  });
  if (!r.data) return { ...plain(r.decision?.reason ?? "I could not look that up."), decision: r.decision };
  const data = r.data;

  // "my last five" wants rows; "who did I pay last month" wants names, most recent first.
  if (!proposal.limit) {
    const names = [...new Set(data.rows.map((row) => row.merchant))];
    if (names.length === 0) {
      return {
        ...plain(`I have no payments recorded for ${data.window === "last_month" ? "last month" : "that period"}.`),
        decision: r.decision,
      };
    }
    const opening = data.window === "last_month" ? `In ${monthOf(data.from)} you paid ` : "You paid ";
    return { ...plain(`${opening}${spokenList(names)}.`), decision: r.decision };
  }

  const rows = data.rows.map(lineOf);
  return {
    ...plain(
      `Your last ${data.rows.length} transaction${data.rows.length === 1 ? "" : "s"}: ${rows.join("; ")}.`,
    ),
    decision: r.decision,
  };
}

/** The month a window starts in, for "In September you paid …". */
function monthOf(from: string | null): string {
  const iso = from ?? "";
  return MONTHS[Number(iso.slice(5, 7)) - 1] ?? "that month";
}

/** Cancel the intent that is actually waiting in this conversation, or say there is none. */
function cancelCase(session: Session, turnText: string, now: string): Applied {
  const pending = session.pending;
  if (!pending) {
    return plain("There is nothing waiting to be sent, so there is nothing for me to cancel.");
  }

  const intent = pending.decision.intent;
  const r = tools.cancelPending.run({
    decisionId: pending.decision.id,
    cancelled: { action: intent.action, amountSen: intent.amountSen, payeeId: intent.payeeId },
    turnText,
    now,
  });
  if (!r.data) return { ...plain(r.decision?.reason ?? "I could not cancel that."), decision: r.decision };

  session.pending = null;
  const amount = intent.amountSen ? ` Your ${rm(intent.amountSen)} has not left your account.` : "";
  return {
    text: `Cancelled — nothing has been sent.${amount}`,
    decision: r.decision,
    execution: null,
    clarification: null,
    ask: null,
  };
}

// ---- changing the payee of a waiting transfer ----

/** A saved person, other than the one already waiting, that the turn names. */
function reassignTarget(text: string, currentPayeeId: string | null): Payee | null {
  return (
    listPayees().find(
      (p) => p.id !== currentPayeeId && (mentions(text, p.displayName) || mentions(text, p.nickname)),
    ) ?? null
  );
}

/**
 * Move a waiting transfer to the person the parent just named. The intent id survives, so the family
 * screen updates the row it is already showing; the amount survives unless the parent typed a new
 * one; and both turns go to the engine, so a scam phrase in either still holds it.
 */
function reassign(pending: Pending, payee: Payee, text: string, now: string, session: Session): Applied {
  const intent = pending.decision.intent;
  const amountSen = parseAmountSen(text) ?? intent.amountSen;
  if (amountSen === null) return plain(`How much would you like to send to ${payee.displayName}?`);

  const r = tools.transfer.run({
    intentId: intent.id,
    payeeId: payee.id,
    amountSen,
    provenance: "typed",
    turnText: `${pending.turnText} ${text}`,
    sessionFlaggedScam: session.flaggedScam,
    sessionBlockedAttempts: session.blockedAttempts,
    sessionPayments: paidIn(session),
    sessionRepeatedPayment: repeatedIn(session, payee.id, amountSen),
    now,
  });

  if (!r.data) {
    return {
      ...plain(`${payee.displayName}: ${r.decision?.reason ?? "I have not sent anything."}`),
      decision: r.decision,
    };
  }

  return {
    text: `Changed to ${payee.displayName}. Sent ${rm(amountSen)}. Your balance is now ${rm(r.data.execution.balanceAfterSen)}.`,
    decision: r.decision,
    execution: r.data.execution,
    clarification: null,
    ask: null,
  };
}

// ---- correction of a stopped intent ----

const CORRECTION_PREFIX = /^\s*(no\b|actually\b|sorry\b|make it\b|i mean\b|change (it|that) to\b|wait\b)/i;

export function isCorrection(text: string): boolean {
  if (CORRECTION_PREFIX.test(text)) return true;
  // Just an amount on its own, while something is waiting for an answer.
  return /^\s*(?:rm|myr)?\s*[\d,]+(?:\.\d{1,2})?\s*(?:rm|myr|ringgit)?\s*[.!]?\s*$/i.test(text);
}

/**
 * Change the amount of the intent that is already waiting, keeping its id and its original words.
 * The original turn is re-gated, so a scam phrase in it still holds the corrected payment.
 */
function correct(pending: Pending, text: string, now: string, session: Session): Applied {
  const amountSen = parseAmountSen(text);
  if (amountSen === null) return plain("What amount would you like instead?");

  const intent = pending.decision.intent;
  if (intent.action !== "transfer" || !intent.payeeId) {
    return plain(
      `That ${intent.action === "pay_bill" ? "bill" : "request"} has a fixed amount of ${intent.amountSen ? rm(intent.amountSen) : "no amount"}, so I cannot change it. Nothing has been sent.`,
    );
  }

  const r = tools.transfer.run({
    intentId: intent.id,
    payeeId: intent.payeeId,
    amountSen,
    provenance: intent.provenance,
    turnText: pending.turnText,
    sessionFlaggedScam: session.flaggedScam,
    sessionBlockedAttempts: session.blockedAttempts,
    sessionPayments: paidIn(session),
    sessionRepeatedPayment: repeatedIn(session, intent.payeeId, amountSen),
    now,
  });

  if (!r.data) return { ...plain(r.decision?.reason ?? "I have not sent anything."), decision: r.decision };
  return {
    text: `Changed to ${rm(amountSen)}. Sent to ${r.data.payee.displayName}. Your balance is now ${rm(r.data.execution.balanceAfterSen)}.`,
    decision: r.decision,
    execution: r.data.execution,
    clarification: null,
    ask: null,
  };
}

/** "Ethan" or a full name picks one of the options the agent already offered. */
function matchOption(text: string, options: { id: string; label: string }[]): string | null {
  const saved = listPayees();
  for (const option of options) {
    const payee = saved.find((p) => p.id === option.id);
    if (!payee) continue;
    if (mentions(text, payee.nickname) || mentions(text, payee.displayName)) return option.id;
  }
  return null;
}
