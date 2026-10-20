import type { Approval } from "@/lib/contract";
import { Chip } from "../ui/Chip";
import { Money } from "../ui/Money";
import { Panel } from "../ui/Panel";

type Row = { key: string; payee: string; date: string; tone: "allow" | "block"; word: string; sen: number | null; at: number };

// Earlier items, seeded like the comp so History is never empty on first load.
const SEEDED: Row[] = [
  { key: "s1", payee: "Jaya Grocer", date: "12 Oct", tone: "allow", word: "Approved", sen: 18420, at: 1 },
  { key: "s2", payee: "Petronas", date: "8 Oct", tone: "allow", word: "Approved", sen: 5000, at: 0 },
  { key: "s3", payee: "Caring Pharmacy", date: "5 Oct", tone: "allow", word: "Allowed", sen: 3100, at: -1 },
  { key: "s4", payee: "Unknown payee 0133...", date: "3 Oct", tone: "block", word: "Stopped", sen: 500000, at: -2 },
];

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function rowFor(a: Approval): Row {
  const approved = a.status === "approved";
  const when = a.resolvedAt ?? a.decision.decidedAt;
  return {
    key: a.decision.id,
    payee: a.decision.intent.payeeName ?? "Held message",
    date: day(when),
    tone: approved ? "allow" : "block",
    word: approved ? "Approved" : a.status === "denied" ? "Denied" : "Expired",
    sen: a.decision.intent.amountSen,
    at: new Date(when).getTime(),
  };
}

export function History({ resolved }: { resolved: Approval[] }) {
  const rows = [...resolved.map(rowFor).sort((x, y) => y.at - x.at), ...SEEDED];
  return (
    <Panel title="History" meta="Last 30 days" className="quiet">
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
            <tr key={r.key}>
              <td>{r.payee}</td>
              <td className="d">{r.date}</td>
              <td>
                <Chip tag tone={r.tone}>
                  {r.word}
                </Chip>
              </td>
              <td className="m">{r.sen == null ? <span className="d">No amount</span> : <Money sen={r.sen} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}
