// ADDITIVE read-only route (frontend glue, not part of CONTRACT.md v1; no existing shape changed).
// The Family panel reads its balance and History from the real bank through this one GET.
import { connection } from "next/server";
import { ledger } from "../_shared/server";
export async function GET() { await connection(); return Response.json(ledger()); }
