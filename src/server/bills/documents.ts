// A bill the parent attached, waiting for a turn that says "pay this". Per session, one at a time:
// the newest upload replaces the last, so "pay this" can only ever mean the bill on screen.

import type { BillMatch } from "./match";
import type { BillFields } from "./read";

export interface PendingBill {
  sessionId: string;
  at: string;
  sha256: string;
  fields: BillFields;
  /** Null when the document named no biller this household has. */
  match: BillMatch | null;
}

const pending = new Map<string, PendingBill>();

/** The newest upload wins: two documents waiting is a question the parent did not ask. */
export function putBill(bill: PendingBill): PendingBill {
  pending.set(bill.sessionId, bill);
  return bill;
}

export function getBill(sessionId: string): PendingBill | null {
  return pending.get(sessionId) ?? null;
}

export function clearBill(sessionId: string): void {
  pending.delete(sessionId);
}

export function resetBills(): void {
  pending.clear();
}
