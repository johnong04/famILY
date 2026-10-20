// STUB — replaced by the real backend at merge. Shape frozen by CONTRACT.md v1.
import { connection, NextResponse } from "next/server";
import type { BillsResponse } from "@/lib/contract";
import { BILLS, BILL_PAYEE } from "@/lib/mock/fixtures";
import { store } from "@/lib/mock/state";

export async function GET() {
  await connection();
  const paid = store().paidPayees;
  const res: BillsResponse = { bills: BILLS.map((b) => ({ ...b, paid: b.paid || paid.has(BILL_PAYEE[b.id]) })) };
  return NextResponse.json(res);
}
