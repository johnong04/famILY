// The weekly digest: what changed this week, in at most five plain sentences, each carrying the
// numbers it was built from. Ledger and stored payees only — no chat text, no model, no wall clock
// beyond the `now` it is given.
//
// Three rules, and a fourth line only when none of them fires:
//   1. a payee paid three or more times this week, with two or fewer payments in the six months before;
//   2. a category this week at double the weekly average the ledger actually covers;
//   3. a payee whose first payment on record is this week.
// "The six months before" is the 182 days up to the start of this week, so the week being described
// never sets its own baseline.

import { getBank, type Transaction } from "@/server/bank/store";
import { listStoredPayees, type StoredPayee } from "@/server/bank/store";

export interface Digest {
  /** The clock this digest was built against. */
  asOf: string;
  /** At most five sentences. When nothing unusual happened, one line that says exactly that. */
  lines: string[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
/** 182 days: close enough to six months for a weekly question, and fixed rather than calendar arithmetic. */
const SIX_MONTHS_MS = 182 * DAY_MS;
const MAX_LINES = 5;

export const NOTHING_UNUSUAL = "Nothing this week went outside your usual pattern.";

function rm(sen: number): string {
  return `RM${Math.floor(sen / 100)}.${String(Math.abs(sen % 100)).padStart(2, "0")}`;
}

interface PayeeWeek {
  id: string;
  name: string;
  count: number;
  totalSen: number;
  /** Payments on the ledger in the six months before this week. */
  before: number;
}

/** A ledger row's payee: the id when the executor wrote one, otherwise the saved payee whose name is the merchant. */
function payeeFor(t: Transaction, byName: Map<string, StoredPayee>): StoredPayee | null {
  if (t.payeeId) return listStoredPayees().find((p) => p.id === t.payeeId) ?? null;
  return byName.get(t.merchant.toLowerCase()) ?? null;
}

export function buildDigest(now: string): Digest {
  const nowMs = Date.parse(now);
  if (!Number.isFinite(nowMs)) throw new RangeError(`invalid now: ${now}`);

  const weekStart = nowMs - WEEK_MS;
  const historyStart = nowMs - SIX_MONTHS_MS;
  const stored = listStoredPayees();
  const byName = new Map(stored.map((p) => [p.displayName.toLowerCase(), p]));

  const weekPayees = new Map<string, PayeeWeek>();
  const beforePayees = new Map<string, number>();
  const weekCategories = new Map<string, number>();
  const beforeCategories = new Map<string, number>();
  /** The earliest prior row, so the weekly average is measured over the span the ledger covers. */
  let earliestMs = Infinity;

  for (const t of getBank().transactions) {
    const at = Date.parse(t.at);
    if (!Number.isFinite(at) || at > nowMs || at < historyStart) continue;

    if (at >= weekStart) {
      weekCategories.set(t.category, (weekCategories.get(t.category) ?? 0) + t.amountSen);
      const p = payeeFor(t, byName);
      if (!p) continue;
      const row = weekPayees.get(p.id) ?? { id: p.id, name: p.displayName, count: 0, totalSen: 0, before: 0 };
      row.count += 1;
      row.totalSen += t.amountSen;
      weekPayees.set(p.id, row);
      continue;
    }

    earliestMs = Math.min(earliestMs, at);
    beforeCategories.set(t.category, (beforeCategories.get(t.category) ?? 0) + t.amountSen);
    const p = payeeFor(t, byName);
    if (p) beforePayees.set(p.id, (beforePayees.get(p.id) ?? 0) + 1);
  }

  const lines: string[] = [];

  // 1. A payee paid three or more times this week when the six months before show two or fewer.
  const repeats = [...weekPayees.values()]
    .map((row) => ({ ...row, before: beforePayees.get(row.id) ?? 0 }))
    .filter((row) => row.count >= 3 && row.before <= 2)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  for (const row of repeats) {
    const history = row.before === 0 ? "after none in the six months before" : `up from ${row.before} in the six months before`;
    lines.push(`${row.name} was paid ${row.count} times this week, ${history}.`);
  }

  // 2. A category at double its weekly average. The average is the prior total over the weeks the
  //    ledger actually covers (at least one, at most 26), so a young ledger does not invent a spike.
  const weeksCovered = Number.isFinite(earliestMs) ? Math.min(26, Math.max(1, Math.ceil((weekStart - earliestMs) / WEEK_MS))) : 0;
  const spikes: { category: string; weekSen: number; avgSen: number }[] = [];
  if (weeksCovered > 0) {
    for (const [category, weekSen] of weekCategories) {
      const beforeSen = beforeCategories.get(category) ?? 0;
      if (beforeSen === 0) continue;
      const avgSen = Math.round(beforeSen / weeksCovered);
      if (weekSen >= avgSen * 2) spikes.push({ category, weekSen, avgSen });
    }
  }
  spikes.sort((a, b) => b.weekSen - a.weekSen);
  for (const s of spikes) {
    lines.push(`Spending on ${s.category} is ${rm(s.weekSen)} this week, against a usual ${rm(s.avgSen)} a week over the last six months.`);
  }

  // 3. A payee whose first payment on record is this week. The stored payee keeps an older payment
  //    date even when the ledger is reset, so it is checked too: a payout in August is not new now.
  for (const row of weekPayees.values()) {
    if ((beforePayees.get(row.id) ?? 0) > 0) continue;
    const record = stored.find((p) => p.id === row.id);
    const seenBefore = record?.lastSentAt != null && Date.parse(record.lastSentAt) < weekStart;
    if (seenBefore) continue;
    lines.push(`${row.name} was paid for the first time this week, ${rm(row.totalSen)} in ${row.count} payment${row.count === 1 ? "" : "s"}.`);
  }

  return { asOf: now, lines: lines.length === 0 ? [NOTHING_UNUSUAL] : lines.slice(0, MAX_LINES) };
}
