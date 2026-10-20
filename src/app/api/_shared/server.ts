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

const mods = { chat, approvals, resolve, payees, bills, spend, audit };
type Mods = typeof mods;

export function server(): Mods {
  const g = globalThis as { __famServer?: Mods };
  return (g.__famServer ??= mods);
}
