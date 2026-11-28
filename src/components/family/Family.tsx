"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { LedgerResponse } from "@/app/api/_shared/server";
import type { Digest } from "@/server/digest/weekly";
import type { ApiError, Approval, ApprovalsResponse, AuditEntry, AuditResponse, ResolveResponse } from "@/lib/contract";
import { Money } from "../ui/Money";
import { DigestCard } from "./DigestCard";
import { EngineLog } from "./EngineLog";
import { useCountUp } from "../arena/useCountUp";
import { EmptyHeld, HeldCard, NoticeCard, PaidCard } from "./HeldCard";
import { History } from "./History";

const PAID_MS = 3000;

/** What /api/scam returns. Structural, so no server module reaches the client bundle. */
type Notice = { id: string; label: string; summary: string; advice: string; approvalId: string | null };

/** Mounted only once the first ledger arrives, so it starts at the real balance and counts down on later changes. */
function Balance({ sen }: { sen: number }) {
  return <Money sen={useCountUp(sen)} />;
}

export function Family() {
  const [pending, setPending] = useState<Approval[]>([]);
  const [resolved, setResolved] = useState<Approval[]>([]);
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [verified, setVerified] = useState<boolean | null>(null);
  const [ledger, setLedger] = useState<LedgerResponse | null>(null);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [digest, setDigest] = useState<Digest | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Approvals just approved: a Paid confirmation stays for about 3s, then collapses into History.
  const [leaving, setLeaving] = useState<{ approval: Approval }[]>([]);
  const [more, setMore] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const load = useCallback(() => {
    Promise.all([
      fetch("/api/approvals").then((r) => (r.ok ? (r.json() as Promise<ApprovalsResponse & { asOf: string }>) : null)),
      fetch("/api/audit?limit=50").then((r) => (r.ok ? (r.json() as Promise<AuditResponse>) : null)),
      fetch("/api/ledger").then((r) => (r.ok ? (r.json() as Promise<LedgerResponse>) : null)),
      fetch("/api/scam").then((r) => (r.ok ? (r.json() as Promise<{ notices: Notice[] }>) : null)),
      fetch("/api/digest").then((r) => (r.ok ? (r.json() as Promise<Digest>) : null)),
    ])
      .then(([ap, au, lg, sc, dg]) => {
        if (lg) setLedger(lg);
        if (sc) setNotices(sc.notices);
        if (dg) setDigest(dg);
        if (ap) {
          setPending(ap.pending);
          setResolved(ap.resolved);
          // The demo world is October 2026. Counting "held for" from the wall clock reads tens of
          // thousands of minutes, so the card counts from the clock the server judged with.
          setNow(Date.parse(ap.asOf));
        }
        if (au) {
          setEntries(au.entries);
          setVerified(au.verified);
        }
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
            setLeaving((l) => [...l, { approval }]);
            timers.current.push(setTimeout(() => setLeaving((l) => l.filter((x) => x.approval.decision.id !== id)), PAID_MS));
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
  const held = pending
    .filter((a) => !leavingIds.has(a.decision.id))
    .sort((a, b) => Number(b.decision.reasonCode === "HOLD_SCAM_SIGNAL") - Number(a.decision.reasonCode === "HOLD_SCAM_SIGNAL") || b.decision.decidedAt.localeCompare(a.decision.decidedAt));

  // Balance and History read only the real bank (/api/ledger); the count-up animates each drop.
  const approvedBy = new Map<string, string>();
  for (const a of resolved) if (a.status === "approved" && a.execution && a.resolvedBy) approvedBy.set(a.execution.ref, a.resolvedBy);
  const [focal, ...older] = held;

  // A tip sits beside the payment it was raised with; anything else stands on its own, and says so
  // without an Approve button. Two at most: this is a live view, not a log.
  const tips = new Map(notices.filter((n) => n.approvalId).map((n) => [n.approvalId, n]));
  const heldIds = new Set(held.map((a) => a.decision.id));
  const standalone = notices.filter((n) => !n.approvalId || !heldIds.has(n.approvalId)).slice(0, 2);

  return (
    <>
      <header>
        <h1>Checking for Aminah</h1>
        <div className="r">
          <span>{loaded ? "Last checked just now" : "Checking"}</span>
          {ledger ? <Balance sen={ledger.balanceSen} /> : <span aria-hidden="true">&nbsp;</span>}
        </div>
      </header>

      {leaving.map((l) => (
        <PaidCard key={l.approval.decision.id} approval={l.approval} />
      ))}
      {standalone.map((n) => (
        <NoticeCard key={n.id} notice={n} />
      ))}
      {focal && (
        <HeldCard key={focal.decision.id} primary={leaving.length === 0} approval={focal} tip={tips.get(focal.decision.id)} now={now} busy={busy === focal.decision.id} error={errors[focal.decision.id]} onResolve={resolve} />
      )}
      {older.length > 0 && (
        <>
          <button type="button" className="more-row" aria-expanded={more} onClick={() => setMore((m) => !m)}>
            {older.length} more waiting
            <span>{more ? "Hide" : "Show"}</span>
          </button>
          {more &&
            older.map((a) => (
              <HeldCard key={a.decision.id} primary={false} approval={a} tip={tips.get(a.decision.id)} now={now} busy={busy === a.decision.id} error={errors[a.decision.id]} onResolve={resolve} />
            ))}
        </>
      )}
      {loaded && held.length === 0 && leaving.length === 0 && <EmptyHeld />}

      {loaded && <DigestCard digest={digest} />}

      <div className="cols">
        <History rows={ledger?.transactions ?? []} approvedBy={approvedBy} loaded={ledger !== null} />
        <EngineLog entries={entries} verified={verified} />
      </div>
    </>
  );
}
