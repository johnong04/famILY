// GET /api/audit?limit=50 — the last entries of the hash chain, newest last, plus whether the chain
// still verifies. The contract entry is a subset of what the log stores, mapped here in one place.

import type { AuditEntry, AuditResponse, ReasonCode } from "@/server/contract";
import { readAuditLog, verify, type AuditEntry as LogEntry } from "@/server/audit/log";
import { fail, json, query } from "./http";

const DEFAULT_LIMIT = 50;

export async function GET(request: Request): Promise<Response> {
  const raw = query(request, "limit");
  const parsed = raw === null ? DEFAULT_LIMIT : Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1000) {
    return fail(400, "BAD_REQUEST", "limit must be a whole number between 1 and 1000.");
  }

  const entries = readAuditLog().slice(-parsed).map(toContract);
  const response: AuditResponse = { entries, verified: verify().ok };
  return json(response);
}

function toContract(entry: LogEntry): AuditEntry {
  return {
    seq: entry.seq,
    at: entry.at,
    event: entry.kind,
    intentId: entry.intentId ?? null,
    reasonCode: (entry.reasonCode as ReasonCode | null) ?? null,
    detail: entry.reason,
    prevHash: entry.prevHash,
    hash: entry.hash,
  };
}
