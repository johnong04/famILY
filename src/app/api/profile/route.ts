// ADDITIVE read-only route (frontend glue, not part of CONTRACT.md v1; no existing shape changed).
// What the agent knows about this parent, over the same bank and demo clock as every other read.
import { connection } from "next/server";
import { server } from "../_shared/server";
export async function GET() { await connection(); return server().profile.GET(); }
