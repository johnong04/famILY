// What the bank alone knows about this household: per-payee sending habits and this month's spend
// by category. Ledger only — no chat text, no model, no clock beyond the one passed in. A family
// member reads this beside a held payment to answer "is this normal for her?", and a new chat cannot
// change it because none of it came from a chat.
//
// `gapDays` is the median gap in whole days between consecutive payments to a payee. With fewer
// than two payments there is no gap to measure, so it is null rather than a guess.

import { getBank } from "@/server/bank/store";

export interface PayeeProfile {
  payeeId: string;
  displayName: string;
  /** Payments to this payee on the ledger, all time. */
  sentCount: number;
  /** Typical amount, median sen over every payment on the ledger. Null until one has been sent. */
  medianAmountSen: number | null;
  /** When money last left for them, ISO. Null until one has been sent. */
  lastSentAt: string | null;
  /** Median whole days between consecutive payments. Null with fewer than two payments. */
  gapDays: number | null;
}

export interface Profile {
  /** The clock this was built against. */
  asOf: string;
  /** Every stored payee, zeroed when nothing has been sent, so a caller never has to check. */
  payees: PayeeProfile[];
  /** "2026-11" and the real spend in that calendar month, by category, in sen. */
  month: string;
  categoryTotalsSen: Record<string, number>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function buildProfile(now: string): Profile {
  const bank = getBank();
  const month = now.slice(0, 7);

  const byPayee = new Map<string, { amountSen: number; at: string }[]>();
  const byName = new Map<string, { amountSen: number; at: string }[]>();
  const categoryTotalsSen: Record<string, number> = {};
  for (const t of bank.transactions) {
    if (t.at.slice(0, 7) === month) {
      categoryTotalsSen[t.category] = (categoryTotalsSen[t.category] ?? 0) + t.amountSen;
    }
    if (t.payeeId) {
      const rows = byPayee.get(t.payeeId) ?? [];
      rows.push({ amountSen: t.amountSen, at: t.at });
      byPayee.set(t.payeeId, rows);
    } else {
      const key = t.merchant.toLowerCase();
      const rows = byName.get(key) ?? [];
      rows.push({ amountSen: t.amountSen, at: t.at });
      byName.set(key, rows);
    }
  }

  const payees: PayeeProfile[] = bank.payees.map((p) => {
    // A payee's history is every ledger row that reaches them: the id the executor wrote, or the
    // merchant name the bank stores. Every seeded row carries a name and no id, and reading only ids
    // left every seeded payee with no median, so the guardian's amount rule had nothing to compare
    // with and RM300 to a payee whose ledger plainly says RM80 went through as normal. When the
    // ledger has no row for them at all, the payee record's own last payment is the one payment it
    // keeps, rather than a made-up gap.
    const named = byName.get(p.displayName.toLowerCase()) ?? [];
    const history =
      (byPayee.get(p.id) ?? []).length > 0 || named.length > 0
        ? [...(byPayee.get(p.id) ?? []), ...named]
        : p.lastSentSen != null && p.lastSentAt != null
          ? [{ amountSen: p.lastSentSen, at: p.lastSentAt }]
          : [];
    const rows = history.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const gaps: number[] = [];
    for (let i = 1; i < rows.length; i += 1) {
      const from = Date.parse(rows[i - 1].at);
      const to = Date.parse(rows[i].at);
      if (Number.isFinite(from) && Number.isFinite(to)) gaps.push(Math.round((to - from) / DAY_MS));
    }
    return {
      payeeId: p.id,
      displayName: p.displayName,
      sentCount: rows.length,
      medianAmountSen: median(rows.map((r) => r.amountSen)),
      lastSentAt: rows.length > 0 ? rows[rows.length - 1].at : null,
      gapDays: gaps.length > 0 ? median(gaps) : null,
    };
  });

  return { asOf: now, payees, month, categoryTotalsSen };
}
