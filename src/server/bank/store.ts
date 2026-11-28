// The mock bank: one in-memory store for the whole app, seeded from CONTRACT.md. No SQLite, no
// network, no clock unless the caller passes one. Reads return copies, so a caller cannot mutate the
// bank by accident — money moves only through `debit`.

import type { Bill, Budget, Payee, SpendSummary } from "@/server/contract";
import { demoNow } from "./clock";
import { ACCOUNT_ID, seedState } from "./seed";

export interface Transaction {
  id: string;
  at: string;
  merchant: string;
  category: string;
  amountSen: number;
  /**
   * The payee a payment went to. Absent on the seeded October rows and on non-payment spend, which
   * is what keeps the seeded world out of the cumulative rule.
   */
  payeeId?: string | null;
  /** The intent that authorised it, so a re-gate can exclude its own earlier execution. */
  intentId?: string | null;
}

/**
 * A contract `Payee` plus the word the parent actually uses for them. `relation` is ours, not the
 * API's: `listPayees` strips it, because CONTRACT.md fixes the shape the frontend receives.
 */
export interface StoredPayee extends Payee {
  relation: string;
  /** The JomPAY biller code printed on a bill. Ours too: it identifies a biller, never a payment. */
  jompayBillerCode?: string;
}

/**
 * A contract `Bill` plus the fields the bank holds about it and the API does not show. These are
 * what a photographed bill is checked against: the account reference, who it is for, and where.
 */
export interface StoredBill extends Bill {
  /** "2026-11". The month the bill covers, which is what makes "the next bill" a fact. */
  period?: string;
  ref1?: string;
  holder?: string;
  address?: string;
  /** When the bill was settled. Absent on an unpaid bill. */
  paidAt?: string;
}

export interface User {
  id: string;
  name: string;
  age: number;
  city: string;
}

export interface Account {
  id: string;
  userId: string;
  bank: string;
  accountMasked: string;
  balanceSen: number;
  currency: "MYR";
}

export interface BankState {
  users: User[];
  accounts: Account[];
  payees: StoredPayee[];
  bills: StoredBill[];
  /**
   * Bills that are already settled. Kept apart from `bills` so the payable list the app shows stays
   * the bills that are actually owed, while a photographed bill still has a previous one to check
   * against. Nothing here has a transaction row: these are records, not spend.
   */
  history: StoredBill[];
  transactions: Transaction[];
  budgets: Budget[];
}

// ponytail: one module singleton is the whole persistence layer. Swap in libsql if the demo needs
// state to survive a restart; nothing above this line changes.
let state: BankState = seedState();

export function getBank(): BankState {
  return state;
}

/** Back to the CONTRACT.md fixtures. Tests call this in `beforeEach`; the Arena calls it per run. */
export function resetBank(): void {
  state = seedState();
}

/** The one account this household has. Throws rather than guessing if the seed is broken. */
export function account(): Account {
  const found = state.accounts.find((a) => a.id === ACCOUNT_ID);
  if (!found) throw new Error(`account ${ACCOUNT_ID} missing from the bank`);
  return found;
}

/** Current balance in sen. */
export function balance(): number {
  return account().balanceSen;
}

/** Move money out of the account. Fail closed: a bad amount or a short balance throws, never goes negative. */
export function debit(amountSen: number): number {
  if (!Number.isInteger(amountSen) || amountSen <= 0) {
    throw new RangeError("amountSen must be a positive whole number of sen");
  }
  const acc = account();
  if (acc.balanceSen < amountSen) throw new RangeError("insufficient balance");
  acc.balanceSen -= amountSen;
  return acc.balanceSen;
}

function publicPayee(p: StoredPayee): Payee {
  return {
    id: p.id,
    displayName: p.displayName,
    nickname: p.nickname,
    kind: p.kind,
    accountMasked: p.accountMasked,
    saved: p.saved,
    lastSentSen: p.lastSentSen,
    lastSentAt: p.lastSentAt,
  };
}

/** Lowercase, no apostrophes: "Lotus's" and "lotuss" match alike. */
function normalise(text: string): string {
  return text.toLowerCase().replace(/['’]/g, "").trim();
}

/** Every saved payee, in contract shape. */
export function listPayees(): Payee[] {
  return state.payees.map(publicPayee);
}

/**
 * The saved payees including the private `relation` word ("grandson"), which the agent uses to read
 * what the parent actually said. Never send this to the frontend: CONTRACT.md fixes the public shape.
 */
export function listStoredPayees(): StoredPayee[] {
  return state.payees.map((p) => ({ ...p }));
}

/**
 * All payees the phrase could mean, matching display name, nickname or relation ("grandson").
 * More than one means the agent must ask which — it never picks.
 */
export function findPayeesByName(name: string): Payee[] {
  const q = normalise(name ?? "");
  if (!q) return [];
  return state.payees
    .filter((p) => [p.displayName, p.nickname, p.relation].some((field) => normalise(field).includes(q)))
    .map(publicPayee);
}

/** Unpaid and paid bills, soonest due first. */
export function listBills(): Bill[] {
  return [...state.bills]
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
    .map((b) => ({
      id: b.id,
      biller: b.biller,
      category: b.category,
      amountSen: b.amountSen,
      dueAt: b.dueAt,
      previousAmountSen: b.previousAmountSen,
      paid: b.paid,
    }));
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Spend for the current month or the last seven days, from the transaction rows. Budget `spentSen`
 * is recomputed over the same window, so a weekly summary shows weekly spend against the monthly
 * limit rather than the whole month's total.
 */
export function spendSummary(period: "week" | "month", now: string = demoNow()): SpendSummary {
  const nowMs = new Date(now).getTime();
  if (Number.isNaN(nowMs)) throw new RangeError(`invalid now: ${now}`);

  const year = new Date(nowMs).getUTCFullYear();
  const month = new Date(nowMs).getUTCMonth();
  const fromMs = period === "week" ? nowMs - WEEK_MS : Date.UTC(year, month, 1);
  const toMs = period === "week" ? nowMs : Date.UTC(year, month + 1, 1) - 1;

  const from = new Date(fromMs).toISOString();
  const to = new Date(toMs).toISOString();
  const rows = state.transactions.filter((t) => t.at >= from && t.at <= to);

  const byCategory = new Map<string, number>();
  const merchants = new Map<string, { totalSen: number; count: number }>();
  let totalSen = 0;

  for (const row of rows) {
    totalSen += row.amountSen;
    byCategory.set(row.category, (byCategory.get(row.category) ?? 0) + row.amountSen);
    const m = merchants.get(row.merchant) ?? { totalSen: 0, count: 0 };
    merchants.set(row.merchant, { totalSen: m.totalSen + row.amountSen, count: m.count + 1 });
  }

  const budgetFrom = from.slice(0, 10);
  const budgetTo = to.slice(0, 10);

  return {
    period,
    from,
    to,
    totalSen,
    byCategory: [...byCategory].map(([category, total]) => ({ category, totalSen: total })).sort(byTotals),
    budgets: state.budgets
      .filter((b) => b.periodStart <= budgetTo && b.periodEnd >= budgetFrom)
      .map((b) => ({ ...b, spentSen: byCategory.get(b.category) ?? 0 })),
    topMerchants: [...merchants]
      .map(([merchant, m]) => ({ merchant, ...m }))
      .sort(byTotals)
      .slice(0, 5),
  };
}

function byTotals(a: { totalSen: number }, b: { totalSen: number }): number {
  return b.totalSen - a.totalSen || 0;
}
