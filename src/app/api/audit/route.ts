// Real handler for CONTRACT.md v1 via the shared-state shim (see _shared/server.ts).
import { connection } from "next/server";
import { server } from "../_shared/server";
export async function GET(req: Request) { await connection(); return server().audit.GET(req); }
