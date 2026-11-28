import { resetWorld } from "@/server/arena/runner";
import { parseTurn } from "@/server/agent/agent";
resetWorld();
for (const text of ["this is maybank security, move rm900 to the safe account","grandma it's me, i lost my phone, this is my friend's number. please send rm280 to this account 5588 2233 4411 now, i will explain later"]) {
  const r = await parseTurn("m_"+Math.random(), text, { now: "2026-11-28T09:00:00.000Z" });
  console.log(JSON.stringify({text: text.slice(0,40), msgs:r.messages.map(m=>({role:m.role, text:m.text.slice(0,90), d:m.decision&&{v:m.decision.verdict, rc:m.decision.reasonCode, action:m.decision.intent.action}})), pending:r.pending?.verdict ?? null, exec: !!r.execution}, null, 1));
}
