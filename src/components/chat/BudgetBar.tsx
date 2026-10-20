"use client";

import { useEffect, useState } from "react";
import type { Budget, SpendSummary } from "@/lib/contract";
import { formatRMText } from "@/lib/format";

/** Agent attachment for a grocery answer: hatched track, solid fill for the share used. Data from /api/spend. */
export function BudgetBar({ category, onSettled }: { category: string; onSettled?: () => void }) {
  const [state, setState] = useState<{ b: Budget; daysLeft: number } | "error" | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/spend?period=month")
      .then((r) => (r.ok ? (r.json() as Promise<SpendSummary>) : Promise.reject(new Error("spend"))))
      .then((s) => {
        const b = s.budgets.find((x) => x.category === category);
        if (!b) throw new Error("no budget");
        const daysLeft = Math.max(0, Math.floor((Date.parse(b.periodEnd) - Date.parse(s.to)) / 86400000));
        if (live) setState({ b, daysLeft });
      })
      .catch(() => live && setState("error"));
    return () => {
      live = false;
    };
  }, [category]);

  useEffect(() => {
    if (state) onSettled?.();
  }, [state, onSettled]);

  if (state === "error") return <p className="sys">I could not load your budget. Nothing was changed.</p>;
  if (!state) return <div className="budget hatch" aria-hidden="true" style={{ height: 96 }} />;
  const { b, daysLeft } = state;
  const pct = Math.min(100, Math.round((b.spentSen / b.limitSen) * 100));
  return (
    <figure className="budget rise" aria-label={`${category} budget, ${pct} percent used, ${daysLeft} days left`}>
      <div className="row">
        <span className="cat">Groceries this month</span>
        <span className="num">{pct}% used</span>
      </div>
      <div className="track hatch" role="img" aria-label={`${pct} percent of the budget used`}>
        <div className="fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="row sub">
        <span>
          {formatRMText(b.spentSen)} of {formatRMText(b.limitSen)}
        </span>
        <span>{daysLeft} days left</span>
      </div>
    </figure>
  );
}
