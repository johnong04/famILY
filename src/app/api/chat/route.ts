// STUB — replaced by the real backend at merge. Shape frozen by CONTRACT.md v1.
import { connection, NextResponse } from "next/server";
import { z } from "zod";
import type { ChatResponse } from "@/lib/contract";
import { handleChat } from "@/lib/mock/engine";
import { apiError, readBody } from "@/lib/mock/http";
import { transcript } from "@/lib/mock/state";

const Body = z.object({ sessionId: z.string().min(1).max(100), text: z.string().min(1).max(2000) });

export async function GET(req: Request) {
  await connection();
  const sessionId = new URL(req.url).searchParams.get("sessionId");
  if (!sessionId) return apiError(400, "bad_request", "sessionId is required.");
  return NextResponse.json({ messages: transcript(sessionId) });
}

export async function POST(req: Request) {
  const body = await readBody(req, Body);
  if (!body.ok) return body.res;
  const res: ChatResponse = handleChat(body.data.sessionId, body.data.text);
  return NextResponse.json(res);
}
