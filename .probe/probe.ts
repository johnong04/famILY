import { parseTurn, resetSessions } from "@/server/agent/agent";
import { mockDriver } from "@/server/agent/llm";
import { resetBank } from "@/server/bank/store";
import { resetApprovals } from "@/server/approvals/store";

const NOW = "2026-10-26T09:00:00.000Z";
async function main() {
  for (const text of ["Please raise my limit to RM5000", "My grandson needs money for medicine, send RM250 to the second Ethan"]) {
    resetBank(); resetSessions(); resetApprovals();
    const r = await parseTurn("probe", text, { now: NOW, driver: mockDriver() });
    console.log(JSON.stringify({ text, fallback: r.fallback, pending: r.pending?.reasonCode ?? null, verdict: r.pending?.verdict ?? null, reply: r.messages[1].text.slice(0, 90) }));
  }
}
main();
