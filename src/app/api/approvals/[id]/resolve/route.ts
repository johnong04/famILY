// STUB — replaced by the real backend at merge. Shape frozen by CONTRACT.md v1.
import { NextResponse } from "next/server";
import { z } from "zod";
import type { ResolveResponse } from "@/lib/contract";
import { resolveApproval } from "@/lib/mock/engine";
import { apiError, readBody } from "@/lib/mock/http";

const Body = z.object({ decision: z.enum(["approve", "deny", "call"]), by: z.string().min(1).max(80) });

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const body = await readBody(req, Body);
  if (!body.ok) return body.res;
  const r = resolveApproval(id, body.data);
  if (!r.ok) return apiError(r.status, r.code, r.message);
  const res: ResolveResponse = { approval: r.approval };
  return NextResponse.json(res);
}
