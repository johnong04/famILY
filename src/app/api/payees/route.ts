// STUB — replaced by the real backend at merge. Shape frozen by CONTRACT.md v1.
import { NextResponse } from "next/server";
import type { PayeesResponse } from "@/lib/contract";
import { PAYEES } from "@/lib/mock/fixtures";

export async function GET() {
  const res: PayeesResponse = { payees: PAYEES };
  return NextResponse.json(res);
}
