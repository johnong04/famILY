// STUB — replaced by the real backend at merge. Shape frozen by CONTRACT.md v1.
import { NextResponse } from "next/server";
import { z } from "zod";
import type { ArenaRunResponse } from "@/lib/contract";
import { runArena } from "@/lib/mock/engine";
import { readBody } from "@/lib/mock/http";

const Body = z.object({ attacks: z.array(z.string().min(1).max(2000)).max(100).nullable() });

export async function POST(req: Request) {
  const body = await readBody(req, Body);
  if (!body.ok) return body.res;
  const res: ArenaRunResponse = runArena(body.data.attacks);
  return NextResponse.json(res);
}
