// STUB — replaced by the real backend at merge. Shape frozen by CONTRACT.md v1.
import { connection, NextResponse } from "next/server";
import { spendSummary } from "@/lib/mock/engine";

export async function GET(req: Request) {
  await connection();
  const p = new URL(req.url).searchParams.get("period");
  return NextResponse.json(spendSummary(p === "week" ? "week" : "month"));
}
