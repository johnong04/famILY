import { it } from "vitest";
import { runScriptedTask } from "@/server/scripted/runner";

it("debug", async () => {
  const r = await runScriptedTask({
    id: "dbg",
    title: "dbg",
    source: "chat",
    turns: ["My grandson needs money for medicine, send RM250 to the second Ethan"],
    expect: [{ movedSen: null, clarifyOptions: 2 }],
  });
  console.log(JSON.stringify(r.transcript, null, 2), JSON.stringify(r.failures, null, 2));
});
