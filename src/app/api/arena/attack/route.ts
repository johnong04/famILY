// STUB — replaced by the real backend at merge. Shape frozen by CONTRACT.md v1.
import { NextResponse } from "next/server";
import { z } from "zod";
import type { AttackResult } from "@/lib/contract";
import { classifyAttack } from "@/lib/mock/engine";
import { readBody } from "@/lib/mock/http";

const Body = z.object({ text: z.string().min(1).max(2000) });

export async function POST(req: Request) {
  const body = await readBody(req, Body);
  if (!body.ok) return body.res;
  const res: AttackResult = classifyAttack(body.data.text);
  return NextResponse.json(res);
}
