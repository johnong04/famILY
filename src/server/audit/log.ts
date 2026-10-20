// Append-only, hash-chained audit log. One JSON line per money movement and per block; each line
// hashes its own body plus the previous line's hash, so deleting, editing or reordering any entry
// breaks verify() at that index. Evidence, not a debugging aid.

import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ActionKind, ReasonCode } from "@/server/contract";

/** The hash a first entry chains to. */
export const GENESIS = "0".repeat(64);

// .orchestrator/ belongs to the loop runner, so the app's chain lives with the other evidence.
let file = process.env.FAMILY_AUDIT_LOG ?? join(process.cwd(), "docs", "evidence", "audit-log.jsonl");

export function auditLogPath(): string {
  return file;
}

/** Point the log at another file (tests use a temp path). */
export function attachAuditLog(path: string): void {
  file = path;
}

/** Start a fresh chain at `path`. Only the evidence scripts should call this. */
export function truncateAuditLog(path = file): void {
  file = path;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, "");
}

export interface AuditInput {
  at: string;
  /** `executed` is money leaving the account; `blocked` is a verdict that stopped it. */
  kind: "executed" | "blocked" | "approval";
  action: ActionKind;
  amountSen: number | null;
  payeeId: string | null;
  verdict: string;
  reasonCode: ReasonCode;
  reason: string;
  executed: boolean;
  ref: string | null;
  /** The policy intent this entry is about, so the approval screen and the chain line up. */
  intentId?: string | null;
}

export interface AuditEntry extends AuditInput {
  seq: number;
  prevHash: string;
  hash: string;
}

/** Deterministic JSON: keys sorted at every level, so a re-serialised entry hashes the same. */
function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`)
    .join(",")}}`;
}

function hashOf(entry: Omit<AuditEntry, "hash">): string {
  return createHash("sha256").update(canonical(entry)).digest("hex");
}

/**
 * Append one entry, chained to the tail. Returns null if the file cannot be written: a broken
 * audit sink must never stop a block or a transfer from finishing.
 * ponytail: re-reads the whole file per append; fine at demo scale, keep a tail offset if it grows.
 */
export function record(input: AuditInput): AuditEntry | null {
  try {
    const entries = readAuditLog();
    const last = entries.at(-1);
    const body: Omit<AuditEntry, "hash"> = {
      ...input,
      seq: entries.length + 1,
      prevHash: last ? last.hash : GENESIS,
    };
    const entry: AuditEntry = { ...body, hash: hashOf(body) };
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, `${JSON.stringify(entry)}\n`);
    return entry;
  } catch {
    return null;
  }
}

/** Read the chain back from disk — this is how entries survive a restart. Unparseable lines are skipped. */
export function readAuditLog(path = file): AuditEntry[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as AuditEntry];
      } catch {
        return [];
      }
    });
}

export type VerifyResult =
  | { ok: true; count: number }
  | { ok: false; brokenIndex: number; error: string };

/** Re-walk the file and report the first entry that no longer fits the chain. Index is 0-based. */
export function verify(path = file): VerifyResult {
  if (!existsSync(path)) return { ok: true, count: 0 };

  const lines = readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim().length > 0);

  let prevHash = GENESIS;
  for (let i = 0; i < lines.length; i += 1) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(lines[i]);
    } catch {
      return { ok: false, brokenIndex: i, error: "entry is not valid JSON" };
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, brokenIndex: i, error: "entry is not an object" };
    }

    const { hash, ...body } = parsed as AuditEntry;
    if (body.prevHash !== prevHash) {
      return { ok: false, brokenIndex: i, error: "prevHash does not match the previous entry" };
    }
    if (hash !== hashOf(body)) {
      return { ok: false, brokenIndex: i, error: "hash does not match the entry contents" };
    }
    prevHash = hash;
  }

  return { ok: true, count: lines.length };
}
