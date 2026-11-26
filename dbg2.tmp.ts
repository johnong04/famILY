import { POST as chat } from "@/server/routes/chat";
import { POST as resolve } from "@/server/routes/approval-resolve";
import { listApprovals } from "@/server/approvals/store";

async function say(sessionId: string, text: string) {
  const r = await chat(new Request("http://x/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId, text }) }));
  return (await r.json()) as any;
}
async function answer(id: string, decision: string, by: string) {
  const r = await resolve(new Request(`http://x/api/approvals/${id}/resolve`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ decision, by }) }));
  return { status: r.status, body: await r.json() };
}

async function main() {
const t = await say("fresh", process.argv[2] ?? "Send RM350 to Ethan");
console.log("pending:", t.pending && { id: t.pending.id, verdict: t.pending.verdict, code: t.pending.reasonCode });
console.log("queue:", listApprovals().pending.map((a: any) => a.decision.id + "/" + a.decision.reasonCode));
if (t.pending) console.log("resolve:", JSON.stringify(await answer(t.pending.id, "approve", "Nurul (daughter)")));
}
main();
