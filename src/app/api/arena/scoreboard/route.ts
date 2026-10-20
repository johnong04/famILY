// STUB — replaced by the real backend at merge. Shape frozen by CONTRACT.md v1.
import { connection, NextResponse } from "next/server";
import { scoreboard } from "@/lib/mock/state";

export async function GET() {
  await connection();
  return NextResponse.json(scoreboard());
}
