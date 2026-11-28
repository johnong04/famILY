// POST /api/bills/upload — one attachment in, what was read and whether it is the bill already held.
// The reader speaks only in fields; this route adds the hash that keys the offline reader, stashes the
// document for the session, and hands the family screen the differences to show.

import { createHash } from "node:crypto";
import { getBill, putBill } from "@/server/bills/documents";
import { matchBill } from "@/server/bills/match";
import { readBill, type BillFields } from "@/server/bills/read";
import { demoNow } from "@/server/bank/clock";
import { body, fail, json } from "./http";

const MAX_BYTES = 6 * 1024 * 1024;

export interface UploadResponse {
  ok: boolean;
  /** Why there are no fields, when there are none. Never a guess at the bill. */
  reason: "unreadable" | "unsupported" | null;
  fields: BillFields | null;
  match: {
    billId: string;
    biller: string;
    amountSen: number;
    amountAgrees: boolean;
    mismatches: { field: string; label: string }[];
  } | null;
}

export async function POST(request: Request): Promise<Response> {
  const input = await body(request);
  const sessionId = input?.sessionId;
  const base64 = input?.base64;
  const mediaType = typeof input?.mediaType === "string" ? input.mediaType : "image/png";
  if (typeof sessionId !== "string" || !sessionId.trim() || typeof base64 !== "string" || !base64) {
    return fail(400, "BAD_REQUEST", "Send JSON with a sessionId and the file as base64.");
  }
  if (mediaType !== "image/png" && mediaType !== "image/jpeg" && mediaType !== "application/pdf") {
    return json<UploadResponse>({ ok: false, reason: "unsupported", fields: null, match: null });
  }
  if (Buffer.byteLength(base64, "base64") > MAX_BYTES) {
    return fail(413, "TOO_LARGE", "That file is larger than 6 MB. Send a photo or a PDF of the bill.");
  }

  const sha256 = createHash("sha256").update(Buffer.from(base64, "base64")).digest("hex");
  const fields = await readBill({ sha256, base64, mediaType });
  if (!fields) {
    return json<UploadResponse>({ ok: false, reason: "unreadable", fields: null, match: null });
  }

  const match = matchBill(fields);
  putBill({ sessionId, at: demoNow(), sha256, fields, match });

  return json<UploadResponse>({
    ok: true,
    reason: null,
    fields,
    match: match?.bill
      ? {
          billId: match.bill.id,
          biller: match.bill.biller,
          amountSen: match.bill.amountSen,
          amountAgrees: match.amountAgrees,
          mismatches: match.mismatches.map((m) => ({ field: m.field, label: m.label })),
        }
      : null,
  });
}

/** The current waiting bill for a screen that reloaded. Read only. */
export async function GET(request: Request): Promise<Response> {
  const sessionId = new URL(request.url).searchParams.get("sessionId");
  if (!sessionId) return fail(400, "BAD_REQUEST", "Add ?sessionId= to read the waiting bill.");
  const waiting = getBill(sessionId);
  return json({ ok: Boolean(waiting), fields: waiting?.fields ?? null });
}
