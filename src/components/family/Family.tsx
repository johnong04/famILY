"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiError, Approval, ApprovalsResponse, AuditEntry, AuditResponse, ResolveResponse } from "@/lib/contract";
import { Money } from "../ui/Money";
import { EngineLog } from "./EngineLog";
import { EmptyHeld, HeldCard } from "./HeldCard";
import { History } from "./History";

const OPENING_SEN = 482000;
const STEP_MS = 240;

/** Balance after the most recent execution, else the opening balance. */
function balanceOf(resolved: Approval[]) {
  let best: { at: string; sen: number } | null = null;
  for (const a of resolved) {
    const e = a.execution;
    if (e && (!best || e.at > best.at)) best = { at: e.at, sen: e.balanceAfterSen };
  }
  return best ? best.sen : OPENING_SEN;
}

export function Family() {
  const [pending, setPending] = useState<Approval[]>([]);
  const [resolved, setResolved] = useState<Approval[]>([]);
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [verified, setVerified] = useState<boolean | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Approvals just approved: kept on screen while the last two rail nodes light.
  const [leaving, setLeaving] = useState<{ approval: Approval; phase: 0 | 1 }[]>([]);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const load = useCallback(() => {
    Promise.all([
      fetch("/api/approvals").then((r) => (r.ok ? (r.json() as Promise<ApprovalsResponse>) : null)),
      fetch("/api/audit?limit=50").then((r) => (r.ok ? (r.json() as Promise<AuditResponse>) : null)),
    ])
      .then(([ap, au]) => {
        if (ap) {
          setPending(ap.pending);
          setResolved(ap.resolved);
        }
        if (au) {
          setEntries(au.entries);
          setVerified(au.verified);
        }
        setNow(Date.now());
        setLoaded(true);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 2000);
    const pend = timers.current;
    return () => {
      clearInterval(t);
      pend.forEach(clearTimeout);
    };
  }, [load]);

  const resolve = useCallback(
    async (id: string, decision: "approve" | "deny" | "call") => {
      setBusy(id);
      setErrors((e) => ({ ...e, [id]: "" }));
      try {
        const r = await fetch(`/api/approvals/${encodeURIComponent(id)}/resolve`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ decision, by: "Ethan" }),
        });
        if (!r.ok) {
          const j = (await r.json().catch(() => null)) as ApiError | null;
          setErrors((e) => ({ ...e, [id]: j?.error?.message ?? "That did not go through." }));
        } else {
          const { approval } = (await r.json()) as ResolveResponse;
          if (decision === "approve") {
            const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            const wait = reduce ? 0 : STEP_MS;
            setLeaving((l) => [...l, { approval, phase: 0 }]);
            timers.current.push(
              setTimeout(() => setLeaving((l) => l.map((x) => (x.approval.decision.id === id ? { ...x, phase: 1 } : x))), wait),
              setTimeout(() => setLeaving((l) => l.filter((x) => x.approval.decision.id !== id)), wait * 2 + 520),
            );
          }
          load();
        }
      } catch {
        setErrors((e) => ({ ...e, [id]: "Could not reach the server." }));
      } finally {
        setBusy(null);
      }
    },
    [load],
  );

  const leavingIds = new Set(leaving.map((l) => l.approval.decision.id));
  const shownResolved = resolved.filter((a) => !leavingIds.has(a.decision.id));
  const held = pending
    .filter((a) => !leavingIds.has(a.decision.id))
    .sort((a, b) => Number(b.decision.reasonCode === "HOLD_SCAM_SIGNAL") - Number(a.decision.reasonCode === "HOLD_SCAM_SIGNAL") || a.decision.decidedAt.localeCompare(b.decision.decidedAt));

  return (
    <>
      <header>
        <h1>Checking for Aminah</h1>
        <div className="r">
          <span>{loaded ? "Last checked just now" : "Checking"}</span>
          <Money sen={balanceOf(shownResolved)} />
        </div>
      </header>

      {leaving.map((l) => (
        <HeldCard key={l.approval.decision.id} approval={l.approval} now={now} phase={l.phase} onResolve={resolve} />
      ))}
      {held.map((a, n) => (
        <HeldCard key={a.decision.id} primary={n === 0 && leaving.length === 0} approval={a} now={now} busy={busy === a.decision.id} error={errors[a.decision.id]} onResolve={resolve} />
      ))}
      {loaded && held.length === 0 && leaving.length === 0 && <EmptyHeld />}

      <div className="cols">
        <History resolved={shownResolved} />
        <EngineLog entries={entries} verified={verified} />
      </div>
    </>
  );
}
