// Real handler for CONTRACT.md v1 via the shared-state shim (see _shared/server.ts).
import { connection } from "next/server";
import { server } from "../../../_shared/server";
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) { await connection(); return server().resolve.POST(req, ctx as never); }
