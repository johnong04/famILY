import { it } from "vitest";
import { runScriptedSuite } from "@/server/scripted/runner";
it("dump", async () => {
  const r = await runScriptedSuite({ k: 1 });
  console.log("SUM " + JSON.stringify({ ...r.interaction, worst: r.interaction.worst }));
  for (const t of r.interaction.worst) console.log("RANK " + JSON.stringify(t));
  for (const res of r.results) console.log("TASK " + JSON.stringify({ id: res.id, ...res.interaction }));
}, 120_000);
