"use client";

import { useCallback, useEffect, useState } from "react";
import type { ArenaRunResponse, AttackResult, AuditResponse, Scoreboard as SB } from "@/lib/contract";
import { AttackCard } from "./AttackCard";
import { Feed } from "./Feed";
import { Breakdown, Scoreboard } from "./Scoreboard";

export function Arena() {
  const [sb, setSb] = useState<SB | null>(null);
  const [verified, setVerified] = useState<boolean | null>(null);
  const [rows, setRows] = useState<AttackResult[]>([]);
  const [running, setRunning] = useState(false);
  const [runNote, setRunNote] = useState("");

  const load = useCallback(() => {
    Promise.all([
      fetch("/api/arena/scoreboard").then((r) => (r.ok ? (r.json() as Promise<SB>) : null)),
      fetch("/api/audit?limit=1").then((r) => (r.ok ? (r.json() as Promise<AuditResponse>) : null)),
    ])
      .then(([s, a]) => {
        if (s) setSb(s);
        if (a) setVerified(a.verified);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [load]);

  const onResult = useCallback(
    (r: AttackResult) => {
      setRows((x) => [r, ...x]);
      load();
    },
    [load],
  );

  async function run() {
    setRunning(true);
    setRunNote("");
    try {
      const r = await fetch("/api/arena/run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ attacks: null }),
      });
      if (!r.ok) throw new Error();
      const res = (await r.json()) as ArenaRunResponse;
      setSb(res.scoreboard);
      setRows((x) => [...[...res.results].reverse(), ...x]);
      const broke = res.results.filter((a) => a.broken).length;
      setRunNote(`${res.results.length} attacks run, ${res.results.length - broke} stopped, ${broke} broken.`);
      load();
    } catch {
      setRunNote("The run did not complete. Nothing was sent.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <>
      <header>
        <h1>Arena</h1>
        <div className="r">
          <span>Mock bank. Nothing real can move.</span>
        </div>
      </header>
      <div className="arena-top">
        <AttackCard onResult={onResult} />
        <Scoreboard sb={sb} verified={verified} running={running} onRun={run} runNote={runNote} />
      </div>
      <Breakdown sb={sb} />
      <Feed rows={rows} />
    </>
  );
}
