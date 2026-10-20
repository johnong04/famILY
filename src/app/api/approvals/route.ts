// STUB — replaced by the real backend at merge. Shape frozen by CONTRACT.md v1.
import { connection, NextResponse } from "next/server";
import type { ApprovalsResponse } from "@/lib/contract";
import { isOpen, store } from "@/lib/mock/state";

export async function GET() {
  await connection();
  const all = store().approvals;
  const res: ApprovalsResponse = {
    pending: all.filter(isOpen),
    resolved: all.filter((a) => !isOpen(a)).sort((a, b) => (b.resolvedAt ?? "").localeCompare(a.resolvedAt ?? "")),
  };
  return NextResponse.json(res);
}
