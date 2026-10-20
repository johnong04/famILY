"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { Bill, BillsResponse } from "@/lib/contract";
import { formatRMText } from "@/lib/format";
import { Chip } from "../ui/Chip";
import { Code } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { Money } from "../ui/Money";
import { Panel } from "../ui/Panel";
import { Empty, Loading, LoadError } from "./states";
import { useApi } from "./useApi";

/** Bills this much above last month are flagged (the engine's own rule decides at payment time). */
const FLAG_PCT = 25;

const due = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kuala_Lumpur" });

/** Percent change from integer sen, one decimal: "+40.6%", "-4.9%". */
function change(b: Bill) {
  const p = b.previousAmountSen > 0 ? ((b.amountSen - b.previousAmountSen) / b.previousAmountSen) * 100 : 0;
  const r = Math.round(p * 10) / 10;
  return { pct: r, text: r === 0 ? "Same as last month" : `${r > 0 ? "+" : ""}${r.toFixed(1)}%` };
}

function Flagged({ b }: { b: Bill }) {
  const c = change(b);
  return (
    <Panel focal className="bill-focal rise">
      <div className="bf-top">
        <Chip tone="hold">Higher than usual</Chip>
        <span className="bf-pct">{c.text}</span>
        <Code>HOLD_UNUSUAL_BILL</Code>
      </div>
      <div className="bf-main">
        <div>
          <p className="bf-name">
            <Icon name="bolt" /> {b.biller}
            <span>Due {due(b.dueAt)}</span>
          </p>
          <Money sen={b.amountSen} className="bf-amt" />
          <p className="bf-prev">Last month {formatRMText(b.previousAmountSen)}</p>
        </div>
        <div className="bf-side">
          <p className="bf-why">
            <b>
              {b.biller} is {formatRMText(b.amountSen)}, up {Math.abs(c.pct).toFixed(1)}% from {formatRMText(b.previousAmountSen)}.
            </b>{" "}
            Paying it needs a family check first.
          </p>
          <Link href="/chat" className="btn ghost">
            <Icon name="chat" /> Open chat
          </Link>
        </div>
      </div>
    </Panel>
  );
}

function Row({ b }: { b: Bill }) {
  const c = change(b);
  return (
    <li className="m-row">
      <div className="m-l">
        <span className="m-name">{b.biller}</span>
        <span className="m-sub">
          {b.paid ? "Paid" : `Due ${due(b.dueAt)}`} · {c.pct === 0 ? c.text : `${c.text} vs ${formatRMText(b.previousAmountSen)}`}
        </span>
      </div>
      <Money sen={b.amountSen} className="m-amt" />
      <Chip tag tone="allow">
        {b.paid ? "Paid" : "OK"}
      </Chip>
    </li>
  );
}

/** Bills: the flagged one is the screen's focal object, the rest are quiet rows. `left`/`right` fill the columns below it. */
export function Bills({ left, right }: { left: ReactNode; right: ReactNode }) {
  const { data, error, loading, retry } = useApi<BillsResponse>("/api/bills", 3000);
  const sorted = data ? [...data.bills].sort((a, b) => a.dueAt.localeCompare(b.dueAt)) : [];
  const flagged = sorted.filter((b) => !b.paid && change(b).pct >= FLAG_PCT);
  const rest = sorted.filter((b) => !flagged.includes(b));

  let body: ReactNode;
  if (error) body = <LoadError onRetry={retry} />;
  else if (loading || !data) body = <Loading label="Loading bills" h={120} />;
  else if (data.bills.length === 0) body = <Empty>No bills are due.</Empty>;
  else if (rest.length === 0) body = <Empty>No other bills are due.</Empty>;
  else
    body = (
      <ul className="m-list">
        {rest.map((b) => (
          <Row key={b.id} b={b} />
        ))}
      </ul>
    );

  return (
    <>
      {flagged.map((b) => (
        <Flagged key={b.id} b={b} />
      ))}
      <div className="mcols">
        <div className="mcol">
          <Panel title="Bills" meta="October" className="quiet">
            {body}
          </Panel>
          {left}
        </div>
        <div className="mcol">{right}</div>
      </div>
    </>
  );
}
