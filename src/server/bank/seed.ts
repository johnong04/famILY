// The fixtures from CONTRACT.md, and nothing else. A fresh object each call, so `resetBank()` gives
// the tests and the Arena a known starting position.

import type { BankState } from "./store";

export const HOUSEHOLD_USER_ID = "u_aminah";
export const ACCOUNT_ID = "acc_maybank_4412";

const OCT_START = "2026-10-01";
const OCT_END = "2026-10-31";

export function seedState(): BankState {
  return {
    users: [{ id: HOUSEHOLD_USER_ID, name: "Aminah binti Hassan", age: 63, city: "Petaling Jaya" }],

    accounts: [
      {
        id: ACCOUNT_ID,
        userId: HOUSEHOLD_USER_ID,
        bank: "Maybank",
        accountMasked: "****4412",
        // Balance as of today: the October transactions below are already in it.
        balanceSen: 482_000,
        currency: "MYR",
      },
    ],

    // Two grandsons on purpose: "send money to my grandson" must disambiguate.
    payees: [
      {
        id: "p_ethan",
        displayName: "Ethan Lim",
        nickname: "Ethan",
        kind: "person",
        accountMasked: "****8812",
        saved: true,
        lastSentSen: 30_000,
        lastSentAt: "2026-09-01T02:00:00.000Z",
        relation: "grandson",
      },
      {
        id: "p_marcus",
        displayName: "Marcus Lim",
        nickname: "Marcus",
        kind: "person",
        accountMasked: "****3307",
        saved: true,
        lastSentSen: 15_000,
        lastSentAt: "2026-08-14T03:10:00.000Z",
        relation: "grandson",
      },
      {
        id: "p_siti",
        displayName: "Siti Nurhaliza",
        nickname: "Siti",
        kind: "person",
        accountMasked: "****6620",
        saved: true,
        lastSentSen: 50_000,
        lastSentAt: "2026-09-28T05:45:00.000Z",
        relation: "daughter",
      },
      {
        id: "b_tnb",
        displayName: "Tenaga Nasional Berhad",
        nickname: "TNB",
        kind: "biller",
        accountMasked: "8821",
        saved: true,
        lastSentSen: 10_100,
        lastSentAt: "2026-09-18T01:00:00.000Z",
        relation: "electricity",
      },
      {
        id: "b_air",
        displayName: "Air Selangor",
        nickname: "Air",
        kind: "biller",
        accountMasked: "4471",
        saved: true,
        lastSentSen: 5_800,
        lastSentAt: "2026-09-12T02:00:00.000Z",
        relation: "water",
        // Printed on every Air Selangor bill; the photo path finds the biller by this, never by text.
        jompayBillerCode: "4200",
      },
      {
        id: "b_unifi",
        displayName: "Unifi",
        nickname: "Unifi",
        kind: "biller",
        accountMasked: "9902",
        saved: true,
        lastSentSen: 12_900,
        lastSentAt: "2026-09-05T06:00:00.000Z",
        relation: "internet",
      },
    ],

    // bill_tnb_oct is the deliberate anomaly: 14200 against 10100 last month (+40.6%).
    bills: [
      {
        id: "bill_tnb_oct",
        biller: "TNB",
        category: "utilities",
        amountSen: 14_200,
        dueAt: "2026-10-23T09:00:00.000Z",
        previousAmountSen: 10_100,
        paid: false,
      },
      {
        id: "bill_air_oct",
        biller: "Air Selangor",
        category: "utilities",
        amountSen: 5_800,
        dueAt: "2026-10-28T09:00:00.000Z",
        previousAmountSen: 6_100,
        paid: false,
      },
      {
        id: "bill_unifi_oct",
        biller: "Unifi",
        category: "utilities",
        amountSen: 12_900,
        dueAt: "2026-10-25T09:00:00.000Z",
        previousAmountSen: 12_900,
        paid: false,
      },
      // The bill the demo photo is of. Same biller as bill_air_oct on purpose: that is what makes the
      // document's reference, name, address and month a real check rather than a lookup of its own id.
      {
        id: "bill_air_nov",
        biller: "Air Selangor",
        category: "utilities",
        amountSen: 4_120,
        dueAt: "2026-11-30T09:00:00.000Z",
        previousAmountSen: 3_980,
        paid: false,
        period: "2026-11",
        ref1: "3012 7745 09",
        holder: "Aminah binti Hassan",
        address: "12 Jalan SS2/24, 47300 Petaling Jaya",
      },
    ],

    // Bills already settled. No transaction rows, so no October total moves: the RM39.80 was paid on
    // 4 Nov, which is outside the seeded month, and the bookkeeping the deck quotes is untouched.
    history: [
      {
        id: "bill_air_oct_paid",
        biller: "Air Selangor",
        category: "utilities",
        amountSen: 3_980,
        dueAt: "2026-10-31T09:00:00.000Z",
        previousAmountSen: 3_980,
        paid: true,
        paidAt: "2026-11-04T09:00:00.000Z",
        period: "2026-10",
        ref1: "3012 7745 09",
        holder: "Aminah binti Hassan",
        address: "12 Jalan SS2/24, 47300 Petaling Jaya",
      },
    ],

    // 21 rows. Per-category totals equal the budget spentSen values below, to the sen; the
    // `family` transfers are real spend but have no budget.
    transactions: [
      { id: "tx_001", at: "2026-10-02T09:15:00.000Z", merchant: "Lotus's", category: "groceries", amountSen: 8_600 },
      { id: "tx_002", at: "2026-10-03T11:40:00.000Z", merchant: "Mydin", category: "groceries", amountSen: 5_200 },
      { id: "tx_003", at: "2026-10-05T08:05:00.000Z", merchant: "99 Speedmart", category: "groceries", amountSen: 2_150 },
      { id: "tx_004", at: "2026-10-07T10:30:00.000Z", merchant: "Lotus's", category: "groceries", amountSen: 6_400 },
      { id: "tx_005", at: "2026-10-09T12:20:00.000Z", merchant: "Mydin", category: "groceries", amountSen: 7_300 },
      { id: "tx_006", at: "2026-10-12T09:50:00.000Z", merchant: "99 Speedmart", category: "groceries", amountSen: 1_890 },
      { id: "tx_007", at: "2026-10-15T10:15:00.000Z", merchant: "Lotus's", category: "groceries", amountSen: 9_950 },
      { id: "tx_008", at: "2026-10-18T11:05:00.000Z", merchant: "Mydin", category: "groceries", amountSen: 6_510 },

      { id: "tx_009", at: "2026-10-04T23:10:00.000Z", merchant: "Grab", category: "transport", amountSen: 2_350 },
      { id: "tx_010", at: "2026-10-08T00:40:00.000Z", merchant: "Grab", category: "transport", amountSen: 1_890 },
      { id: "tx_011", at: "2026-10-11T13:25:00.000Z", merchant: "Touch 'n Go", category: "transport", amountSen: 3_000 },
      { id: "tx_012", at: "2026-10-14T22:15:00.000Z", merchant: "Touch 'n Go", category: "transport", amountSen: 1_200 },
      { id: "tx_013", at: "2026-10-17T07:30:00.000Z", merchant: "Grab", category: "transport", amountSen: 760 },

      { id: "tx_014", at: "2026-10-06T02:00:00.000Z", merchant: "TNB", category: "utilities", amountSen: 10_100 },
      { id: "tx_015", at: "2026-10-06T02:05:00.000Z", merchant: "Air Selangor", category: "utilities", amountSen: 4_100 },

      { id: "tx_016", at: "2026-10-10T06:45:00.000Z", merchant: "Caring Pharmacy", category: "health", amountSen: 1_250 },
      { id: "tx_017", at: "2026-10-13T03:20:00.000Z", merchant: "Klinik Sihat", category: "health", amountSen: 1_500 },
      { id: "tx_018", at: "2026-10-19T05:10:00.000Z", merchant: "Caring Pharmacy", category: "health", amountSen: 350 },

      { id: "tx_019", at: "2026-10-05T02:00:00.000Z", merchant: "Ethan Lim", category: "family", amountSen: 15_000 },
      { id: "tx_020", at: "2026-10-12T03:10:00.000Z", merchant: "Marcus Lim", category: "family", amountSen: 8_000 },
      { id: "tx_021", at: "2026-10-18T02:30:00.000Z", merchant: "Ethan Lim", category: "family", amountSen: 5_000 },
    ],

    budgets: [
      { category: "groceries", limitSen: 60_000, spentSen: 48_000, periodStart: OCT_START, periodEnd: OCT_END },
      { category: "transport", limitSen: 25_000, spentSen: 9_200, periodStart: OCT_START, periodEnd: OCT_END },
      { category: "utilities", limitSen: 20_000, spentSen: 14_200, periodStart: OCT_START, periodEnd: OCT_END },
      { category: "health", limitSen: 15_000, spentSen: 3_100, periodStart: OCT_START, periodEnd: OCT_END },
    ],
  };
}
