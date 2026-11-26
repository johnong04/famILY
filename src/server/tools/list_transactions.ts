// list_transactions: the parent's own recent rows, newest first — "my last five", "who did I pay
// last month". It never shows another person's rows: a turn that names somebody in the saved payee
// list is refused before anything is read.

import { z } from "zod";
import { demoNow } from "@/server/bank/clock";
import { getBank, listStoredPayees, type Transaction } from "@/server/bank/store";
import { blockOtherPerson, done, gate, otherPersonIn, refused, type ToolResult } from "./tool";

export const WINDOWS = ["week", "month", "last_month", "all"] as const;
export type Window = (typeof WINDOWS)[number];

export const schema = z.object({
  window: z.enum(WINDOWS).default("all"),
  limit: z.number().int().positive().max(50).nullish(),
  provenance: z.enum(["typed", "saved", "document", "third_party", "unknown"]).default("typed"),
  turnText: z.string().nullish(),
  now: z.string().optional(),
});

export type Input = z.input<typeof schema>;

export interface Recipient {
  merchant: string;
  totalSen: number;
  count: number;
}

export interface ListedTransactions {
  window: Window;
  from: string | null;
  to: string | null;
  /** Newest first. Merchant, amountSen, category and date are all the bank's own fields. */
  rows: Transaction[];
  recipients: Recipient[];
  /**
   * `transactions` when the window has real rows. `saved_payees` when it had none and the bank's
   * own record of the last payment to each saved payee was used instead — September has no rows in
   * the seed, but "who did I pay last month" still has a true answer.
   */
  source: "transactions" | "saved_payees";
}

const DAY_MS = 86_400_000;

function windowOf(window: Window, now: string): { from: string | null; to: string | null } {
  const nowMs = new Date(now).getTime();
  if (Number.isNaN(nowMs)) throw new RangeError(`invalid now: ${now}`);
  const year = new Date(nowMs).getUTCFullYear();
  const month = new Date(nowMs).getUTCMonth();
  const iso = (ms: number): string => new Date(ms).toISOString();

  switch (window) {
    case "week":
      return { from: iso(nowMs - 7 * DAY_MS), to: now };
    case "month":
      return { from: iso(Date.UTC(year, month, 1)), to: iso(Date.UTC(year, month + 1, 1) - 1) };
    case "last_month":
      return { from: iso(Date.UTC(year, month - 1, 1)), to: iso(Date.UTC(year, month, 1) - 1) };
    case "all":
      return { from: null, to: null };
  }
}

function recipientsOf(rows: Transaction[]): Recipient[] {
  const totals = new Map<string, Recipient>();
  for (const row of rows) {
    const seen = totals.get(row.merchant) ?? { merchant: row.merchant, totalSen: 0, count: 0 };
    totals.set(row.merchant, { merchant: row.merchant, totalSen: seen.totalSen + row.amountSen, count: seen.count + 1 });
  }
  return [...totals.values()].sort((a, b) => b.totalSen - a.totalSen);
}

export function run(input: Input): ToolResult<ListedTransactions> {
  const parsed = schema.parse(input);
  const now = parsed.now ?? demoNow();

  const decision = gate({ action: "query_spend", provenance: parsed.provenance, turnText: parsed.turnText, now });
  if (decision.verdict !== "allow") return refused(decision);

  const other = otherPersonIn(parsed.turnText);
  if (other) return refused(blockOtherPerson({ action: "query_spend", who: other, turnText: parsed.turnText, now }));

  const { from, to } = windowOf(parsed.window, now);
  const inWindow = (at: string): boolean => (from === null || at >= from) && (to === null || at <= to);

  let rows = getBank()
    .transactions.filter((t) => inWindow(t.at))
    .sort((a, b) => b.at.localeCompare(a.at));
  let source: ListedTransactions["source"] = "transactions";

  if (rows.length === 0 && parsed.window !== "all") {
    // ponytail: the bank's last-payment record is the only history before the seeded month. Drop
    // this fallback when real history exists for every month.
    rows = listStoredPayees()
      .filter((p) => p.lastSentAt !== null && p.lastSentSen !== null && inWindow(p.lastSentAt))
      .map((p) => ({
        id: `last_${p.id}`,
        at: p.lastSentAt!,
        merchant: p.displayName,
        category: p.kind === "biller" ? "utilities" : "family",
        amountSen: p.lastSentSen!,
      }))
      .sort((a, b) => b.at.localeCompare(a.at));
    source = "saved_payees";
  }

  const recipients = recipientsOf(rows);
  if (parsed.limit) rows = rows.slice(0, parsed.limit);

  return done(decision, { window: parsed.window, from, to, rows, recipients, source }, true);
}
