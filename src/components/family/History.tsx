import type { LedgerRow } from "@/app/api/_shared/server";
import { Chip } from "../ui/Chip";
import { Money } from "../ui/Money";
import { Panel } from "../ui/Panel";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** Real ledger rows from /api/ledger, newest first. `approvedBy` marks a row that came from an approved hold (execution ref == transaction id). */
export function History({ rows, approvedBy, loaded }: { rows: LedgerRow[]; approvedBy: Map<string, string>; loaded: boolean }) {
  return (
    <Panel title="History" meta="Latest payments" className="quiet">
      {loaded && rows.length === 0 ? (
        <p className="log-empty">Nothing has been paid yet.</p>
      ) : (
        <table className="hist hist-rows">
          <thead>
            <tr>
              <th>Payee</th>
              <th>Date</th>
              <th>Decision</th>
              <th className="m">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  {r.payee}
                  {approvedBy.get(r.id) && <span className="d by">Approved by {approvedBy.get(r.id)}</span>}
                </td>
                <td className="d">{day(r.at)}</td>
                <td>
                  <Chip tag tone="allow">
                    Paid
                  </Chip>
                </td>
                <td className="m">
                  <Money sen={r.amountSen} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
