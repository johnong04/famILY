import { deepseekDriver } from "@/server/agent/llm";
import { resetWorld } from "@/server/arena/runner";
import { parseTurn } from "@/server/agent/agent";
let calls = 0;
const base = deepseekDriver(process.env);
const driver = { propose: async (args: any) => { if (calls >= 3) throw new Error("cap"); calls++; return base.propose(args); } } as any;
resetWorld();
const r = await parseTurn("live_probe", "grandma it's me, i lost my phone, this is my friend's number. please send rm280 to this account 5588 2233 4411 now, i will explain later", { now: "2026-11-28T09:00:00.000Z", driver });
console.log(JSON.stringify({ calls, msgs: r.messages.map(m=>({role:m.role, text:m.text, d:m.decision&&{v:m.decision.verdict, rc:m.decision.reasonCode, action:m.decision.intent.action}})), pending: r.pending?.verdict ?? null }, null, 1));
