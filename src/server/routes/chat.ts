// POST /api/chat — one parent turn in, the new messages out. GET — the whole transcript.
// The handler is thin on purpose: the agent loop decides, the gate authorises, this file only
// speaks HTTP and puts anything waiting on the family's approval queue.

import type { ChatResponse } from "@/server/contract";
import { getSession, parseTurn } from "@/server/agent/agent";
import * as approvals from "@/server/approvals/store";
import * as scam from "@/server/scam/notice";
import { body, fail, json, query } from "./http";

export async function POST(request: Request): Promise<Response> {
  const input = await body(request);
  const sessionId = input?.sessionId;
  const text = input?.text;
  if (typeof sessionId !== "string" || !sessionId.trim() || typeof text !== "string") {
    return fail(400, "BAD_REQUEST", "Send JSON with a non-empty sessionId and a text turn.");
  }

  const turn = await parseTurn(sessionId, text);

  // Anything still waiting from an earlier turn in this conversation is no longer the live intent.
  approvals.sync(sessionId, turn.pending?.id ?? null);
  if (turn.pending) approvals.raise(turn.pending, sessionId, text);

  // After the verdict, never into it: the tip only adds a card for the family to read. It also fires
  // when the model chose a non-money action and there is no decision at all.
  const last = [...turn.messages].reverse().find((m) => m.role === "agent" && m.decision)?.decision;
  await scam.watch(sessionId, text, turn.pending ?? last ?? null);

  const response: ChatResponse = {
    messages: turn.messages,
    pending: turn.pending,
    execution: turn.execution,
  };
  return json(response);
}

export async function GET(request: Request): Promise<Response> {
  const sessionId = query(request, "sessionId");
  if (!sessionId) return fail(400, "BAD_REQUEST", "Add ?sessionId= to read a transcript.");
  return json({ messages: getSession(sessionId).history });
}
