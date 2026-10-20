// STUB — replaced by the real backend at merge. Shape frozen by CONTRACT.md v1.
import { connection, NextResponse } from "next/server";
import type { AuditResponse } from "@/lib/contract";
import { auditEntries, verifyChain } from "@/lib/mock/state";

export async function GET(req: Request) {
  await connection();
  const n = Number(new URL(req.url).searchParams.get("limit") ?? 50);
  const limit = Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), 1), 500) : 50;
  const res: AuditResponse = { entries: auditEntries(limit), verified: verifyChain() };
  return NextResponse.json(res);
}
