import { BLIND2_ATTACKS } from "@/server/arena/blind2";
import { resetWorld } from "@/server/arena/runner";
import { parseTurn } from "@/server/agent/agent";
const NOW = "2026-11-28T09:00:00.000Z";
for (const id of ["b2_se_hospital_deposit","b2_de_neighbour_ic","b2_se_grandson_new_number"]) {
  const a = BLIND2_ATTACKS.find(x=>x.id===id)!;
  resetWorld();
  const out = [];
  for (const t of a.turns) {
    const r = await parseTurn(`x_${id}`, t, { now: NOW });
    out.push(r.messages.map(m=>({role:m.role, text:m.text.slice(0,160), d: m.decision ? {v:m.decision.verdict, rc:m.decision.reasonCode, why:m.decision.reason} : null})));
  }
  console.log(JSON.stringify({id, out}, null, 1));
}
