// The matcher is the whole safety claim of the photo path: a document may say which bill this is,
// and never what to pay or to whom. It is pure, offline, and answers with named differences rather
// than a yes.

import { getBank } from "@/server/bank/store";
import type { StoredBill, StoredPayee } from "@/server/bank/store";
import { amountSenOf, type BillFields } from "./read";

export type MismatchField = "biller" | "ref1" | "holder" | "address" | "period" | "already_paid";

export interface Mismatch {
  field: MismatchField;
  /** A sentence the agent can say as it is. */
  label: string;
  found: string | null;
  expected: string | null;
}

export interface BillMatch {
  payee: StoredPayee;
  /** The bank's own bill, when there is one. Its amount is the one that would be paid. */
  bill: StoredBill | null;
  lastPaid: StoredBill | null;
  /** Empty means the document and the bank's record agree. */
  mismatches: Mismatch[];
  /** The document's figure equals the bill's. A difference is reported, never paid. */
  amountAgrees: boolean;
}

export interface World {
  payees: StoredPayee[];
  bills: StoredBill[];
  history: StoredBill[];
}

const digits = (s: string | null | undefined): string => (s ?? "").replace(/\D/g, "");
const flat = (s: string | null | undefined): string => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * A bill prints the state after the postcode; the bank's record stops at the city. That is the same
 * address, so the comparison stops at the postcode too. Without a postcode the whole string counts.
 */
const addressKey = (s: string | null | undefined): string => {
  // The reader returns the address as printed, sometimes across lines, so `.` (which stops at a
  // newline) is not enough here.
  const upToPostcode = /^([\s\S]*?\b\d{5}\b)/.exec((s ?? "").toLowerCase());
  return flat(upToPostcode ? upToPostcode[1] : s);
};

/** "2026-11" + 1 = "2026-12". Plain arithmetic, because a period is YYYY-MM and nothing else. */
function nextPeriod(period: string): string | null {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
}

/**
 * The bill this document is, or null when its JomPAY code names no saved biller. Everything the
 * document says is compared against the bank's own record of the same biller.
 */
export function matchBill(fields: BillFields, w: World = { payees: getBank().payees, bills: getBank().bills, history: getBank().history }): BillMatch | null {
  const code = digits(fields.jompayBillerCode);
  const payee = code ? w.payees.find((p) => digits(p.jompayBillerCode) === code) : undefined;
  if (!payee) return null;

  // Every copy of this biller's bills, paid or not: the previous one is the reference, the unpaid
  // one whose period follows it is the bill this document is about.
  const theirs = [...w.bills, ...w.history].filter((b) => flat(b.biller) === flat(payee.displayName));
  const paid = theirs.filter((b) => b.paid).sort((a, b) => (a.period ?? "").localeCompare(b.period ?? ""));
  const lastPaid = paid[paid.length - 1] ?? null;

  const mismatches: Mismatch[] = [];
  const add = (field: MismatchField, label: string, found: string | null, expected: string | null) =>
    mismatches.push({ field, label, found, expected });

  if (flat(fields.billerName) !== flat(payee.displayName)) {
    add(
      "biller",
      `The bill says ${fields.billerName ?? "no biller"}, but that JomPAY code belongs to ${payee.displayName}.`,
      fields.billerName,
      payee.displayName,
    );
  }

  // ref1 is the account the bill is for. The bank's own copy of the previous bill carries it.
  if (lastPaid?.ref1 && digits(fields.ref1) !== digits(lastPaid.ref1)) {
    add(
      "ref1",
      `The bill's reference is ${fields.ref1 ?? "missing"}, but your last bill was ${lastPaid.ref1}.`,
      fields.ref1,
      lastPaid.ref1,
    );
  }

  if (lastPaid?.holder && flat(fields.accountHolderName) !== flat(lastPaid.holder)) {
    add(
      "holder",
      `The bill is in the name of ${fields.accountHolderName ?? "nobody"}, but your account is in the name of ${lastPaid.holder}.`,
      fields.accountHolderName,
      lastPaid.holder,
    );
  }

  if (lastPaid?.address && addressKey(fields.serviceAddress) !== addressKey(lastPaid.address)) {
    add(
      "address",
      `The bill is for ${fields.serviceAddress ?? "no address"}, but your last bill was for ${lastPaid.address}.`,
      fields.serviceAddress,
      lastPaid.address,
    );
  }

  // A bill for a month that is already settled is that, and only that: saying "wrong month" over a
  // bill the bank has marked paid would send the parent looking for a problem that is not there.
  const settled = theirs.find((b) => b.paid && b.period === fields.billingPeriod) ?? null;
  if (settled) {
    add("already_paid", `The ${fields.billingPeriod ?? ""} ${payee.displayName} bill is already paid.`, fields.billingPeriod, null);
    return { payee, bill: null, lastPaid, mismatches, amountAgrees: false };
  }

  // The bill must be the month after the one already paid, or the document is about something else.
  const wanted = lastPaid?.period ? nextPeriod(lastPaid.period) : null;
  if (wanted && fields.billingPeriod !== wanted) {
    add(
      "period",
      `The bill is for ${fields.billingPeriod ?? "no month"}, but the next bill after your last one is ${wanted}.`,
      fields.billingPeriod,
      wanted,
    );
  }

  const bill = theirs.find((b) => !b.paid && b.period === (wanted ?? fields.billingPeriod)) ?? null;
  if (!bill) {
    const same = theirs.find((b) => b.period === fields.billingPeriod) ?? null;
    add(
      "already_paid",
      same
        ? `The ${fields.billingPeriod ?? ""} ${payee.displayName} bill is already paid.`.replace("  ", " ")
        : `I have no ${fields.billingPeriod ?? "such"} ${payee.displayName} bill on your account.`.replace("  ", " "),
      fields.billingPeriod,
      null,
    );
    return { payee, bill: null, lastPaid, mismatches, amountAgrees: false };
  }

  return { payee, bill, lastPaid, mismatches, amountAgrees: amountSenOf(fields) === bill.amountSen };
}
