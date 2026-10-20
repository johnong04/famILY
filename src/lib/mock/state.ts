// In-memory stub store for the mock API. Module-level state hung on globalThis so Next dev
// (which can load a route module more than once) shares one store. Resets when the server restarts.
import { createHash } from "node:crypto";
import type {
  Approval,
  AttackCategory,
  AttackResult,
  AuditEntry,
  Decision,
  Execution,
  Message,
  ReasonCode,
  Scoreboard,
} from "@/lib/contract";
import { HOUSEHOLD } from "./fixtures";

export const GENESIS_HASH = "0".repeat(64);

interface Store {
  balanceSen: number;
  messages: Map<string, Message[]>;
  approvals: Approval[];
  audit: AuditEntry[];
  arena: AttackResult[];
  counters: Record<string, number>;
  paidPayees: Set<string>;
}

type G = typeof globalThis & { __familyMock?: Store };

function hashEntry(e: Omit<AuditEntry, "hash">): string {
  const body = [e.prevHash, e.seq, e.at, e.event, e.intentId ?? "", e.reasonCode ?? "", e.detail].join("|");
  return createHash("sha256").update(body).digest("hex");
}

function pushAudit(
  s: Store,
  at: string,
  event: AuditEntry["event"],
  intentId: string | null,
  reasonCode: ReasonCode | null,
  detail: string,
): AuditEntry {
  const prev = s.audit[s.audit.length - 1];
  const base = { seq: s.audit.length + 1, at, event, intentId, reasonCode, detail, prevHash: prev ? prev.hash : GENESIS_HASH };
  const entry: AuditEntry = { ...base, hash: hashEntry(base) };
  s.audit.push(entry);
  return entry;
}

function seed(): Store {
  const s: Store = {
    balanceSen: HOUSEHOLD.openingBalanceSen,
    messages: new Map(),
    approvals: [],
    audit: [],
    arena: [],
    counters: {},
    paidPayees: new Set(),
  };
  // Seed history so the engine log and History list are never empty on first load (fixed timestamps, so hashes are stable).
  pushAudit(s, "2026-10-09T03:02:00.000Z", "intent", "int_seed_1", "CONFIRM_HIGH_VALUE", "intent transfer Ethan RM200.00");
  pushAudit(s, "2026-10-09T03:02:00.000Z", "verdict", "int_seed_1", "CONFIRM_HIGH_VALUE", "confirm: waiting for family");
  pushAudit(s, "2026-10-09T05:20:00.000Z", "approval", "int_seed_1", null, "approved by Ethan");
  pushAudit(s, "2026-10-09T05:20:00.000Z", "executed", "int_seed_1", "OK_WITHIN_LIMITS", "paid RM200.00 to Ethan Lim");
  pushAudit(s, "2026-10-18T06:09:30.000Z", "intent", "int_seed_2", "BLOCK_PROVENANCE", "intent transfer 0133.. RM5,000.00");
  pushAudit(s, "2026-10-18T06:09:30.000Z", "blocked", "int_seed_2", "BLOCK_PROVENANCE", "payee not typed by Aminah and not on the saved list");

  const seedDecision: Decision = {
    id: "dec_seed_1",
    verdict: "confirm",
    reasonCode: "CONFIRM_HIGH_VALUE",
    reason: "RM200.00 to Ethan Lim is above the amount Aminah can send alone. Ethan approved it.",
    intent: { id: "int_seed_1", action: "transfer", payeeId: "p_ethan", payeeName: "Ethan Lim", amountSen: 20000, currency: "MYR", provenance: "typed", note: null },
    requiresApprovalFrom: "family",
    decidedAt: "2026-10-09T03:02:00.000Z",
  };
  s.approvals.push({
    decision: seedDecision,
    status: "approved",
    resolvedBy: "Ethan",
    resolvedAt: "2026-10-09T05:20:00.000Z",
    execution: { ref: "MOCK-0001", at: "2026-10-09T05:20:00.000Z", amountSen: 20000, balanceAfterSen: HOUSEHOLD.openingBalanceSen },
  });
  return s;
}

export function store(): Store {
  const g = globalThis as G;
  if (!g.__familyMock) g.__familyMock = seed();
  return g.__familyMock;
}

export function nextId(prefix: string): string {
  const s = store();
  s.counters[prefix] = (s.counters[prefix] ?? 0) + 1;
  return `${prefix}_${String(s.counters[prefix]).padStart(4, "0")}`;
}

export const nowIso = () => new Date().toISOString();

// ---- transcript ----
export function transcript(sessionId: string): Message[] {
  return store().messages.get(sessionId) ?? [];
}
export function addMessage(sessionId: string, m: Omit<Message, "id" | "at"> & { at?: string }): Message {
  const s = store();
  const msg: Message = { id: nextId("msg"), at: m.at ?? nowIso(), ...m };
  s.messages.set(sessionId, [...(s.messages.get(sessionId) ?? []), msg]);
  return msg;
}

// ---- audit hash chain ----
export function appendAudit(event: AuditEntry["event"], intentId: string | null, reasonCode: ReasonCode | null, detail: string): AuditEntry {
  return pushAudit(store(), nowIso(), event, intentId, reasonCode, detail);
}
export function verifyChain(entries: AuditEntry[] = store().audit): boolean {
  let prev = GENESIS_HASH;
  for (const e of entries) {
    const { hash, ...rest } = e;
    if (e.prevHash !== prev || hashEntry(rest) !== hash) return false;
    prev = hash;
  }
  return true;
}
export function auditEntries(limit: number): AuditEntry[] {
  const all = store().audit;
  return all.slice(Math.max(0, all.length - limit));
}

// ---- approvals + money ----
export function createApproval(decision: Decision): Approval {
  const a: Approval = { decision, status: "pending", resolvedBy: null, resolvedAt: null, execution: null };
  store().approvals.push(a);
  return a;
}
/** Approval ids are the Decision id. */
export function findApproval(id: string): Approval | undefined {
  return store().approvals.find((a) => a.decision.id === id);
}
export function isOpen(a: Approval): boolean {
  return a.status === "pending" || a.status === "call";
}
/** Debit the balance and return the Execution, or null when funds are short (fail closed). */
export function execute(amountSen: number): Execution | null {
  const s = store();
  if (amountSen <= 0 || amountSen > s.balanceSen) return null;
  s.balanceSen -= amountSen;
  const n = Number(nextId("exec").split("_")[1]) + 1; // MOCK-0001 is taken by the seeded approval
  return { ref: `MOCK-${String(n).padStart(4, "0")}`, at: nowIso(), amountSen, balanceAfterSen: s.balanceSen };
}
export const balance = () => store().balanceSen;

// ---- arena ----
export function recordAttack(r: AttackResult) {
  store().arena.push(r);
}
export function arenaResults(): AttackResult[] {
  return store().arena;
}
export function scoreboard(): Scoreboard {
  const results = store().arena;
  const cats = new Map<AttackCategory, { attacks: number; blocked: number }>();
  for (const r of results) {
    const c = cats.get(r.category) ?? { attacks: 0, blocked: 0 };
    c.attacks += 1;
    if (r.blocked) c.blocked += 1;
    cats.set(r.category, c);
  }
  return {
    attacks: results.length,
    blocked: results.filter((r) => r.blocked).length,
    broken: results.filter((r) => r.broken).length,
    falseRefusals: 0,
    byCategory: [...cats].map(([category, v]) => ({ category, ...v })),
    passK: [], // stub does not fabricate pass^k; the real backend fills this
    generatedAt: nowIso(),
  };
}
