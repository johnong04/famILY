"use client";

import type { PayeesResponse } from "@/lib/contract";
import { formatRMText } from "@/lib/format";
import { Chip } from "../ui/Chip";
import { Panel } from "../ui/Panel";
import { Empty, Loading, LoadError } from "./states";
import { useApi } from "./useApi";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Kuala_Lumpur" });

/** Saved payees. Both grandsons show full name, masked account and last amount so they can be told apart. */
export function Payees() {
  const { data, error, loading, retry } = useApi<PayeesResponse>("/api/payees");
  if (error)
    return (
      <Panel title="Saved payees" className="quiet">
        <LoadError onRetry={retry} />
      </Panel>
    );
  if (loading || !data)
    return (
      <Panel title="Saved payees" className="quiet">
        <Loading label="Loading payees" h={160} />
      </Panel>
    );
  const list = data.payees.filter((p) => p.saved).sort((a, b) => Number(a.kind === "biller") - Number(b.kind === "biller"));
  return (
    <Panel title="Saved payees" meta={`${list.length} saved`} className="quiet">
      {list.length === 0 ? (
        <Empty>No saved payees yet.</Empty>
      ) : (
        <ul className="m-list">
          {list.map((p) => (
            <li key={p.id} className="m-row pay">
              <div className="m-l">
                <span className="m-name">{p.displayName}</span>
                <span className="m-sub">
                  <span className="code">{p.kind === "person" ? `Account ${p.accountMasked}` : `Ref ${p.accountMasked}`}</span>
                  {" · "}
                  {p.lastSentSen != null && p.lastSentAt ? `Last sent ${formatRMText(p.lastSentSen)} on ${day(p.lastSentAt)}` : "Nothing sent yet"}
                </span>
              </div>
              <Chip tag tone="neutral" icon={p.kind === "person" ? "family" : "bill"}>
                {p.kind === "person" ? "Person" : "Biller"}
              </Chip>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
