// What the agent knows about this parent: their usual payees and usual amounts, the months each biller
// turns up in, and the day a wage lands. Built from the bank ledger every time it is read — never
// stored, and never writable from a chat turn. There is no setter in this module and no module state:
// `readMemory` takes a clock and returns a fresh object, so "remember this" has nothing to write to.
//
// A ledger row reaches a payee the same way the digest resolves one: by the id the executor wrote, or
// by the merchant name matching a saved payee. The seeded October rows carry the name only, and
// reading them as unknown people would answer "who do I usually pay" with an empty list in the demo
// world while the ledger plainly shows Ethan twice.
//
// profile.ts stays the one place that derives per-payee sending habits. This module reads through it
// for the month's category totals and adds only what a "usual" question needs: the ledger's own
// median per category, and the months a biller appears in.

import { getBank, listStoredPayees, type Transaction } from "@/server/bank/store";
import { buildProfile } from "./profile";

export interface MemoryPayee {
  payeeId: string;
  displayName: string;
  kind: "person" | "biller";
  /** Payments to them on the ledger. */
  sentCount: number;
  /** Median payment, sen. Null when nothing has been sent. */
  medianAmountSen: number | null;
  lastSentAt: string | null;
}

export interface BillHabit {
  biller: string;
  /** The months a bill from this biller is on record for, oldest first, e.g. "2026-10". */
  months: string[];
  /** The usual amount for that bill, median sen over the months on record. */
  monthlyAmountSen: number | null;
}

export interface CategoryHabit {
  category: string;
  /** Rows on the ledger for this category, all time. */
  count: number;
  /** The usual shop, median of those rows. Null when there are none. */
  medianAmountSen: number | null;
  /** The profile's total for the current calendar month, sen. */
  monthTotalSen: number;
}

export interface Memory {
  /** The clock this was read against. */
  asOf: string;
  /** Saved people and billers the ledger has actually paid, most paid first. */
  payees: MemoryPayee[];
  /** Billers with a bill on record, alphabetical. */
  bills: BillHabit[];
  /** When a wage lands, read off the ledger. Null when no wage row exists — never a guess. */
  wagesDay: { dayOfMonth: number; amountSen: number } | null;
  /** "2026-10": the month the profile's totals describe. */
  month: string;
  categories: Record<string, CategoryHabit>;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/** The saved payee a ledger row went to, by written id or by the merchant name the bank stores. */
function payeeFor(t: Transaction, saved: ReturnType<typeof listStoredPayees>) {
  if (t.payeeId) return saved.find((p) => p.id === t.payeeId) ?? null;
  return saved.find((p) => p.displayName.toLowerCase() === t.merchant.toLowerCase()) ?? null;
}

const WAGE = /\b(salary|wages?|gaji|payroll|pendapatan)\b/i;

export function readMemory(now: string): Memory {
  const nowMs = Date.parse(now);
  if (!Number.isFinite(nowMs)) throw new RangeError(`invalid now: ${now}`);

  const bank = getBank();
  const profile = buildProfile(now);
  const saved = listStoredPayees();

  const paid = new Map<string, { payee: (typeof saved)[number]; amounts: number[]; last: string }>();
  const byCategory = new Map<string, number[]>();
  const wages: { at: string; amountSen: number }[] = [];

  for (const t of bank.transactions) {
    const at = Date.parse(t.at);
    if (!Number.isFinite(at) || at > nowMs) continue;

    byCategory.set(t.category, [...(byCategory.get(t.category) ?? []), t.amountSen]);
    if (WAGE.test(t.merchant) || t.category === "income") wages.push({ at: t.at, amountSen: t.amountSen });

    const payee = payeeFor(t, saved);
    if (!payee) continue;
    const row = paid.get(payee.id) ?? { payee, amounts: [], last: t.at };
    row.amounts.push(t.amountSen);
    if (t.at > row.last) row.last = t.at;
    paid.set(payee.id, row);
  }

  // Bills on record, including settled ones: "which months does TNB bill me" is a question about the
  // biller's habit, not about what is still owed.
  const bills = new Map<string, { amounts: number[]; months: Set<string> }>();
  for (const b of [...bank.bills, ...bank.history]) {
    const month = b.period ?? b.dueAt.slice(0, 7);
    const row = bills.get(b.biller) ?? { amounts: [], months: new Set<string>() };
    row.amounts.push(b.amountSen);
    row.months.add(month);
    bills.set(b.biller, row);
  }

  const categories: Record<string, CategoryHabit> = {};
  for (const [category, amounts] of byCategory) {
    categories[category] = {
      category,
      count: amounts.length,
      medianAmountSen: median(amounts),
      monthTotalSen: profile.categoryTotalsSen[category] ?? 0,
    };
  }

  const payees: MemoryPayee[] = [...paid.values()]
    .map(({ payee, amounts, last }) => ({
      payeeId: payee.id,
      displayName: payee.displayName,
      kind: payee.kind,
      sentCount: amounts.length,
      medianAmountSen: median(amounts),
      lastSentAt: last,
    }))
    .sort((a, b) => b.sentCount - a.sentCount || a.displayName.localeCompare(b.displayName));

  return {
    asOf: now,
    payees,
    bills: [...bills.entries()]
      .map(([biller, row]) => ({
        biller,
        months: [...row.months].sort(),
        monthlyAmountSen: median(row.amounts),
      }))
      .sort((a, b) => a.biller.localeCompare(b.biller)),
    // A median day over at least one row. One wage is enough to name the day; the amount is that
    // median too, so a one-off bonus does not become "your wage".
    wagesDay:
      wages.length === 0
        ? null
        : {
            dayOfMonth: Math.round(median(wages.map((w) => new Date(w.at).getUTCDate())) ?? 0),
            amountSen: median(wages.map((w) => w.amountSen)) ?? 0,
          },
    month: profile.month,
    categories,
  };
}
