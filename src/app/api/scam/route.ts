// Real handler for the family's scam tips via the shared-state shim (see _shared/server.ts).
import { connection } from "next/server";
import { server } from "../_shared/server";
export async function GET() { await connection(); return server().scam.GET(); }
