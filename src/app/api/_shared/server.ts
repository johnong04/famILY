// Glue between the Next route files and the real backend in src/server/routes.
// Two Next 16 production behaviours bite module-level backend state: each route bundle can get its own
// copy of src/server (so chat and approvals would not share a queue), and a GET that reads no request
// is prerendered at build time. Hold ONE copy of the handlers on globalThis, and call connection()
// in every route so nothing is prerendered. Frontend-owned; src/server is untouched.
import * as chat from "@/server/routes/chat";
import * as approvals from "@/server/routes/approvals";
import * as resolve from "@/server/routes/approval-resolve";
import * as payees from "@/server/routes/payees";
import * as bills from "@/server/routes/bills";
import * as spend from "@/server/routes/spend";
import * as audit from "@/server/routes/audit";
import * as scam from "@/server/routes/scam";
import * as billUpload from "@/server/routes/bill-upload";
import * as digest from "@/server/routes/digest";
import * as profile from "@/server/routes/profile";
import * as bank from "@/server/bank/store";

const mods = { chat, approvals, resolve, payees, bills, spend, audit, scam, billUpload, digest, profile };
type Mods = typeof mods;

export function server(): Mods {
  const g = globalThis as { __famServer?: Mods };
  return (g.__famServer ??= mods);
}

export type LedgerRow = { id: string; at: string; payee: string; category: string; amountSen: number };
export type LedgerResponse = { balanceSen: number; transactions: LedgerRow[] };

/** Read-only view of the real bank: current balance and the 10 newest outgoing transactions. */
export function ledger(): LedgerResponse {
  const rows = [...bank.getBank().transactions].sort((a, b) => b.at.localeCompare(a.at));
  return {
    balanceSen: bank.balance(),
    transactions: rows.slice(0, 10).map((t) => ({ id: t.id, at: t.at, payee: t.merchant, category: t.category, amountSen: t.amountSen })),
  };
}
