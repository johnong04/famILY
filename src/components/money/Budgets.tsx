"use client";

import type { Budget, SpendSummary } from "@/lib/contract";
import { formatRMText } from "@/lib/format";
import { Chip } from "../ui/Chip";
import { Money } from "../ui/Money";
import { Panel } from "../ui/Panel";
import { Empty, Loading, LoadError } from "./states";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type View = { s?: SpendSummary; error: boolean; loading: boolean; retry: () => void };

function BudgetRow({ b, now, top }: { b: Budget; now: number; top?: boolean }) {
  const pct = b.limitSen > 0 ? Math.round((b.spentSen / b.limitSen) * 100) : 0;
  const daysLeft = Math.max(0, Math.floor((Date.parse(b.periodEnd) - now) / 86400000));
  const left = b.limitSen - b.spentSen;
  const nudge = pct >= 80 && left > 0 && daysLeft > 0;
  return (
    <li className="bud">
      <div className="bud-h">
        <span className="m-name">{cap(b.category)}</span>
        {pct > 100 ? (
          <Chip tag tone="block">
            Over budget
          </Chip>
        ) : (
          <span className="bud-pct">{pct}% used</span>
        )}
      </div>
      <div className="bud-track hatch" role="img" aria-label={`${cap(b.category)}: ${pct} percent of the budget used`}>
        <div className={`bud-fill${top ? " top" : ""}`} style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
      <div className="bud-sub">
        <span>
          {formatRMText(b.spentSen)} of {formatRMText(b.limitSen)}
        </span>
        <span>{daysLeft} days left</span>
      </div>
      {nudge && (
        <p className="bud-nudge">
          {formatRMText(left)} left for {daysLeft} days, about {formatRMText(Math.floor(left / daysLeft))} a day.
        </p>
      )}
    </li>
  );
}

export function Budgets({ s, error, loading, retry }: View) {
  if (error)
    return (
      <Panel title="Budgets" className="quiet">
        <LoadError onRetry={retry} />
      </Panel>
    );
  if (loading || !s)
    return (
      <Panel title="Budgets" className="quiet">
        <Loading label="Loading budgets" h={160} />
      </Panel>
    );
  const now = Date.parse(s.to);
  const used = (b: Budget) => (b.limitSen > 0 ? b.spentSen / b.limitSen : 0);
  const topCat = s.budgets.reduce<Budget | null>((m, b) => (!m || used(b) > used(m) ? b : m), null)?.category;
  return (
    <Panel title="Budgets" meta="Monthly limits" className="quiet">
      {s.budgets.length === 0 ? (
        <Empty>No budgets are set.</Empty>
      ) : (
        <ul className="bud-list">
          {s.budgets.map((b) => (
            <BudgetRow key={b.category} b={b} now={now} top={b.category === topCat} />
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function Merchants({ s, error, loading, retry, period }: View & { period: "month" | "week" }) {
  const title = `Top merchants, ${period === "week" ? "last 7 days" : "this month"}`;
  if (error)
    return (
      <Panel title={title} className="quiet">
        <LoadError onRetry={retry} />
      </Panel>
    );
  if (loading || !s)
    return (
      <Panel title={title} className="quiet">
        <Loading label="Loading spending" h={160} />
      </Panel>
    );
  return (
    <Panel
      title={title}
      meta={
        <>
          Total <Money sen={s.totalSen} className="m-tot" />
        </>
      }
      className="quiet"
    >
      {s.topMerchants.length === 0 ? (
        <Empty>No spending in this period.</Empty>
      ) : (
        <ul className="m-list">
          {s.topMerchants.map((m) => (
            <li key={m.merchant} className="m-row">
              <div className="m-l">
                <span className="m-name">{m.merchant}</span>
                <span className="m-sub">
                  {m.count} {m.count === 1 ? "payment" : "payments"}
                </span>
              </div>
              <Money sen={m.totalSen} className="m-amt" />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
