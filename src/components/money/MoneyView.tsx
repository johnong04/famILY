"use client";

import { useState } from "react";
import type { SpendSummary } from "@/lib/contract";
import { Bills } from "./Bills";
import { Budgets, Merchants } from "./Budgets";
import { Payees } from "./Payees";
import { useApi } from "./useApi";

type Period = "month" | "week";

export function MoneyView() {
  const [period, setPeriod] = useState<Period>("month");
  const { data, error, loading, retry } = useApi<SpendSummary & { asOf: string }>(`/api/spend?period=${period}`);
  const view = { s: data, error, loading, retry };
  return (
    <>
      <header>
        <h1>Money for Aminah</h1>
        <div className="seg" role="group" aria-label="Spending period">
          {(["month", "week"] as const).map((p) => (
            <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)}>
              {p === "month" ? "This month" : "This week"}
            </button>
          ))}
        </div>
      </header>
      <Bills
        left={<Budgets {...view} />}
        right={
          <>
            <Payees />
            <Merchants {...view} period={period} />
          </>
        }
      />
    </>
  );
}
