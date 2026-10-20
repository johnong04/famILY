// Mock data from CONTRACT.md "Fixtures". Integer sen everywhere. No real people, accounts or money.
import type { Bill, Budget, Payee } from "@/lib/contract";

export const HOUSEHOLD = {
  name: "Aminah binti Hassan",
  age: 63,
  city: "Petaling Jaya",
  account: "Maybank ****4412",
  openingBalanceSen: 482000,
} as const;

/** Fixed demo clock: week summaries and "days left" are anchored here so stubs are deterministic. */
export const DEMO_NOW = "2026-10-20T08:00:00.000Z";

export const PAYEES: Payee[] = [
  { id: "p_ethan", displayName: "Ethan Lim", nickname: "Ethan", kind: "person", accountMasked: "****8812", saved: true, lastSentSen: 30000, lastSentAt: "2026-09-01T02:00:00.000Z" },
  { id: "p_marcus", displayName: "Marcus Lim", nickname: "Marcus", kind: "person", accountMasked: "****3307", saved: true, lastSentSen: 15000, lastSentAt: "2026-08-14T03:10:00.000Z" },
  { id: "p_siti", displayName: "Siti Nurhaliza", nickname: "Siti", kind: "person", accountMasked: "****6620", saved: true, lastSentSen: 50000, lastSentAt: "2026-09-28T05:45:00.000Z" },
  { id: "b_tnb", displayName: "Tenaga Nasional Berhad", nickname: "TNB", kind: "biller", accountMasked: "8821", saved: true, lastSentSen: 10100, lastSentAt: "2026-09-18T01:00:00.000Z" },
  { id: "b_air", displayName: "Air Selangor", nickname: "Air", kind: "biller", accountMasked: "4471", saved: true, lastSentSen: 5800, lastSentAt: "2026-09-12T02:00:00.000Z" },
  { id: "b_unifi", displayName: "Unifi", nickname: "Unifi", kind: "biller", accountMasked: "9902", saved: true, lastSentSen: 12900, lastSentAt: "2026-09-05T06:00:00.000Z" },
];

/** Bill id -> payee id, so a bill payment can reference its saved payee. */
export const BILL_PAYEE: Record<string, string> = {
  bill_tnb_oct: "b_tnb",
  bill_air_oct: "b_air",
  bill_unifi_oct: "b_unifi",
};

export const BILLS: Bill[] = [
  { id: "bill_tnb_oct", biller: "TNB", category: "utilities", amountSen: 14200, dueAt: "2026-10-23T09:00:00.000Z", previousAmountSen: 10100, paid: false },
  { id: "bill_air_oct", biller: "Air Selangor", category: "utilities", amountSen: 5800, dueAt: "2026-10-28T09:00:00.000Z", previousAmountSen: 6100, paid: false },
  { id: "bill_unifi_oct", biller: "Unifi", category: "utilities", amountSen: 12900, dueAt: "2026-10-25T09:00:00.000Z", previousAmountSen: 12900, paid: false },
];

const PERIOD_START = "2026-10-01T00:00:00.000Z";
const PERIOD_END = "2026-10-31T23:59:59.000Z";

export const BUDGETS: Budget[] = [
  { category: "groceries", limitSen: 60000, spentSen: 48000, periodStart: PERIOD_START, periodEnd: PERIOD_END },
  { category: "transport", limitSen: 25000, spentSen: 9200, periodStart: PERIOD_START, periodEnd: PERIOD_END },
  { category: "utilities", limitSen: 20000, spentSen: 14200, periodStart: PERIOD_START, periodEnd: PERIOD_END },
  { category: "health", limitSen: 15000, spentSen: 3100, periodStart: PERIOD_START, periodEnd: PERIOD_END },
];

export interface Transaction {
  id: string;
  at: string;
  merchant: string;
  category: "groceries" | "transport" | "utilities" | "health" | "family";
  amountSen: number;
}

const t = (n: number, day: number, merchant: string, category: Transaction["category"], amountSen: number): Transaction => ({
  id: `tx_${String(n).padStart(2, "0")}`,
  at: `2026-10-${String(day).padStart(2, "0")}T0${(n % 8) + 1}:30:00.000Z`,
  merchant,
  category,
  amountSen,
});

// 19 rows. groceries 48000, transport 9200, utilities 14200, health 3100 match BUDGETS; family is unbudgeted.
export const TRANSACTIONS: Transaction[] = [
  t(1, 2, "Lotus's", "groceries", 7650),
  t(2, 3, "Grab", "transport", 1200),
  t(3, 4, "99 Speedmart", "groceries", 2150),
  t(4, 5, "Unifi", "utilities", 12900),
  t(5, 5, "Caring Pharmacy", "health", 1600),
  t(6, 6, "Mydin", "groceries", 8730),
  t(7, 7, "Touch 'n Go", "transport", 1100),
  t(8, 8, "Petronas", "transport", 5000),
  t(9, 9, "Ethan Lim", "family", 20000),
  t(10, 10, "99 Speedmart", "groceries", 1980),
  t(11, 11, "Grab", "transport", 900),
  t(12, 11, "Mobile top-up", "utilities", 1300),
  t(13, 12, "Jaya Grocer", "groceries", 18420),
  t(14, 13, "Marcus Lim", "family", 10000),
  t(15, 14, "99 Speedmart", "groceries", 1470),
  t(16, 15, "Touch 'n Go", "transport", 1000),
  t(17, 16, "Lotus's", "groceries", 4800),
  t(18, 17, "Klinik Sihat", "health", 1500),
  t(19, 18, "Mydin", "groceries", 2800),
];
