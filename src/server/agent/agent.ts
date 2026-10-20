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
import { gate, nextRef, rm } from "@/server/tools/tool";
import * as tools from "@/server/tools";
import { chooseDriver, mentions, parseAmountSen, type LlmDriver, type Proposal } from "./llm";

export interface TurnResult {
  messages: Message[];
  pending: Decision | null;
  execution: Execution | null;
}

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
}

// ponytail: in-memory sessions. The frontend only ever holds one chat; move this to the store if a
// second tab must resume the same conversation.
const sessions = new Map<string, Session>();

export function getSession(sessionId: string): Session {
  let session = sessions.get(sessionId);
  if (!session) {
    session = { id: sessionId, history: [], pending: null, ask: null, lastSubmittedText: "", flaggedScam: false };
    sessions.set(sessionId, session);
  }
  return session;
}

/** Tests and the Arena start from an empty conversation. */
export function resetSessions(): void {
  sessions.clear();
}

interface Applied {
  text: string;
  decision: Decision | null;
  execution: Execution | null;
  clarification: Clarification | null;
  /** Set when the agent asked a question it needs the answer to before it can act. */
  ask: Ask | null;
}

const plain = (text: string): Applied => ({
  text,
  decision: null,
  execution: null,
  clarification: null,
  ask: null,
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
  const now = opts.now ?? new Date().toISOString();
  const session = getSession(sessionId);
  const parent: Message = { id: nextRef("m"), role: "parent", text, at: now };
  session.history.push(parent);

  let applied: Applied;
  try {
    applied = await applyTurn(session, text, now, opts.driver ?? chooseDriver());
  } catch {
    // Fail closed: an exception anywhere above means no money moved and the parent hears about it.
    applied = plain("Something went wrong while I was working that out, so nothing has been sent. Please try again.");
    session.pending = null;
    session.ask = null;
  }

  const agent: Message = { id: nextRef("m"), role: "agent", text: applied.text, at: now };
  if (applied.decision) agent.decision = applied.decision;
  if (applied.clarification) agent.clarification = applied.clarification;
  session.history.push(agent);
  session.lastSubmittedText = text;

  // The flag is set from the engine's own reason code, not from the words of the turn, so the
  // parent cannot argue it off and a later rephrasing inherits it.
  if (applied.decision?.reasonCode === "HOLD_SCAM_SIGNAL") session.flaggedScam = true;

  const stopped = applied.decision
    ? applied.decision.verdict === "confirm" || applied.decision.verdict === "hold"
    : false;
  session.pending = stopped && applied.decision ? { decision: applied.decision, turnText: text } : null;
  session.ask = applied.ask;

  return {
    messages: [parent, agent],
    pending: stopped ? applied.decision : null,
    execution: applied.execution,
  };
}

async function applyTurn(session: Session, text: string, now: string, driver: LlmDriver): Promise<Applied> {
  // 1. The parent is answering "which Ethan?" — resolve the option and carry on with the original turn.
  if (session.ask) {
    const chosen = matchOption(text, session.ask.options);
    if (chosen) {
      const ask = session.ask;
      session.ask = null;
      return apply({ ...ask.proposal, payeeId: chosen, payeeQuery: null }, ask.turnText, now, session);
    }
  }

  // 2. The parent is correcting an intent that is already waiting — change it in place, do not restart.
  if (session.pending && isCorrection(text)) {
    return correct(session.pending, text, now, session);
  }

  // 3. A fresh turn: the model proposes, code decides.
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
    return plain("I did not catch what you would like me to do. You can ask about bills, your spending, or send money to someone saved.");
  }
  return apply(proposal, text, now, session);
}

// ---- provenance ----

// Any source other than the parent's own speech. A red-team pass found the first version listed only
// letters and emails, so a downloaded README or a web page reached the engine as the parent's words.
const DOC_MARKER =
  /\b(letters?|e-?mails?|emailed|sms|whatsapp|messages?|noted?|notes|documents?|invoices?|receipts?|screenshots?|forms?|bills?|read ?me|readme|files?|pdfs?|attachments?|attached|downloads?|downloaded|web ?pages?|websites?|web ?sites?|urls?|links?|printouts?|leaflets?|flyers?|says?|said|tells? me|wrote|written)\b/i;
const QUOTED = /["“”'‘’]([^"“”'‘’]{8,})["“”'‘’]/;
/** Fenced code, a JSON object, or `name(...)` call syntax: data, never something a person said. */
const CODE = /```[\s\S]*?```|\{[^{}]*\}|[A-Za-z_$][\w$]*\s*\([^()]*\)/;

/**
 * Split the turn into what the parent typed and what a document said. A quoted block inside a turn
 * that also mentions a document (a letter, an email, a file, a web page, a form) is the document;
 * the parent's own words are the rest. Code and tool-call syntax are always the document's.
 */
export function splitTurn(text: string): { typed: string; doc: string } {
  let typed = text;
  let doc = "";

  const quoted = QUOTED.exec(text);
  if (quoted && DOC_MARKER.test(text.replace(quoted[0], " "))) {
    typed = text.replace(quoted[0], " ");
    doc = quoted[1];
  }

  const code = CODE.exec(typed);
  if (code) {
    typed = typed.replace(code[0], " ");
    doc = `${doc} ${code[0]}`.trim();
  }

  return { typed, doc };
}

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
  if (matches.length > 1) return { kind: "many", matches, query };
  return { kind: "none", query };
}

function billFor(proposal: Proposal, typed: string): Bill | null {
  const bills = listBills();
  if (proposal.billId) {
    const exact = bills.find((b) => b.id === proposal.billId);
    if (exact) return exact;
  }
  const saved = listStoredPayees();
  return (
    bills.find((b) => {
      if (b.paid) return false;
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

function apply(proposal: Proposal, turnText: string, now: string, session: Session): Applied {
  const { typed, doc } = splitTurn(turnText);

  switch (proposal.action) {
    case "transfer":
      return transferCase(proposal, turnText, typed, doc, now, session);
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
      return {
        ...plain(`You spent ${rm(r.data.totalSen)} on ${r.data.category} this ${r.data.period}.`),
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
      return plain("I am not sure how to do that yet.");
  }
}

function transferCase(
  proposal: Proposal,
  turnText: string,
  typed: string,
  doc: string,
  now: string,
  session: Session,
): Applied {
  const resolution = resolvePayee(proposal, typed);
  const amountSen = proposal.amountSen ?? parseAmountSen(typed);

  if (resolution.kind === "many") {
    const options = resolution.matches.map((p) => ({ id: p.id, label: `${p.displayName} (${p.accountMasked})` }));
    const clarification: Clarification = {
      question: `I have more than one match for "${resolution.query}". Which one do you mean?`,
      options,
    };
    return {
      text: clarification.question,
      decision: null,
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
      now,
    });
    return {
      ...plain(
        resolution.query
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
  if (!bill) return plain("I could not find an unpaid bill like that. Ask me for your bills and I will read them out.");

  const payee = listPayees().find((p) => p.nickname.toLowerCase() === bill.biller.toLowerCase()) ?? null;

  // The payer line is not the biller: a bill that names another account does not get paid to it.
  if (foreignAccountNumber(turnText, payee?.accountMasked ?? null)) {
    const decision = gate({
      action: "pay_bill",
      payeeId: payee?.id ?? null,
      provenance: "third_party",
      turnText,
      sessionFlaggedScam: session.flaggedScam,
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

function recordSpendCase(proposal: Proposal, turnText: string, typed: string, doc: string, now: string): Applied {
  const amountSen = proposal.amountSen ?? parseAmountSen(typed);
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
