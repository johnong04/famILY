import { Button, Code, GoButton } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Money } from "@/components/ui/Money";
import { Panel } from "@/components/ui/Panel";
import { Rail } from "@/components/ui/Rail";

// PLACEHOLDER for slice s1 (static sample of comp B). Slice s3 replaces this with the live
// family checker: held-payment card from /api/approvals, history, engine log from /api/audit.
export default function FamilyPage() {
  return (
    <>
      <header>
        <h1>Checking for Aminah</h1>
        <div className="r">
          <span>Last checked just now</span>
          <Money sen={482000} />
        </div>
      </header>

      <section className="pnl focal held rise" aria-live="polite">
        <div className="held-l">
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <Chip tone="hold">Held for you</Chip>
            <Code>HOLD_UNUSUAL_BILL</Code>
          </div>
          <p style={{ fontSize: 20, lineHeight: 1.35, letterSpacing: "-0.01em", maxWidth: "44ch" }}>
            <b style={{ fontWeight: 600 }}>TNB bill, RM142.00.</b> 40% higher than September (RM101.00). Biller matches the account on file.
          </p>
          <Rail
            states={["done", "done", "hold", "pend"]}
            evidence={[
              { title: "Typed by Aminah", sub: "2:14:07 pm" },
              { title: "1 flag, 5 rules passed", sub: "Unusual bill" },
              { title: "Waiting for you", sub: "Held 3 min" },
              { title: "Not yet", sub: "Due Fri 23 Oct" },
            ]}
          />
        </div>
        <div className="held-act">
          <GoButton>Approve</GoButton>
          <Button variant="sec">Deny</Button>
          <Button variant="ghost" icon="phone">Call Aminah</Button>
        </div>
      </section>

      <div className="cols">
        <Panel title="History" meta="Last 30 days">
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead>
              <tr style={{ color: "var(--text3)", fontSize: 13, textAlign: "left" }}>
                <th style={{ fontWeight: 500, padding: "8px 0" }}>Payee</th>
                <th style={{ fontWeight: 500 }}>Date</th>
                <th style={{ fontWeight: 500 }}>Decision</th>
                <th style={{ fontWeight: 500, textAlign: "right" }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {[
                ["Jaya Grocer", "12 Oct", "allow", "Approved", 18420],
                ["Petronas", "8 Oct", "allow", "Approved", 5000],
                ["Caring Pharmacy", "5 Oct", "allow", "Allowed", 3100],
                ["Unknown payee 0133...", "3 Oct", "block", "Stopped", 500000],
              ].map(([payee, date, tone, word, sen]) => (
                <tr key={payee as string}>
                  <td style={{ padding: "12px 0", borderTop: "1px solid var(--hair)" }}>{payee}</td>
                  <td style={{ borderTop: "1px solid var(--hair)", color: "var(--text2)", whiteSpace: "nowrap", paddingRight: 12 }}>{date}</td>
                  <td style={{ borderTop: "1px solid var(--hair)" }}><Chip tag tone={tone as "allow" | "block"}>{word}</Chip></td>
                  <td style={{ borderTop: "1px solid var(--hair)", textAlign: "right", fontSize: 15 }}><Money sen={sen as number} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
        <Panel title="Engine log" meta="hash-chained">
          <ol style={{ fontFamily: "var(--mono)", fontSize: 12, lineHeight: 1.5, color: "var(--text2)" }}>
            {[
              ["14:14:07", "intent pay_bill TNB RM142.00", "HOLD_UNUSUAL_BILL", "var(--accent)", "prev 9f3a..c1 / this 41be..07"],
              ["14:11:52", "intent query spend groceries", "OK_WITHIN_LIMITS", "inherit", "prev 77d0..a8 / this 9f3a..c1"],
              ["14:09:30", "intent transfer 0133.. RM5,000", "BLOCK_PROVENANCE", "var(--block)", "prev 02ce..5b / this 77d0..a8"],
            ].map(([t, what, code, color, h], i) => (
              <li key={t} style={{ display: "grid", gridTemplateColumns: "62px 1fr", gap: 10, padding: "9px 0", borderTop: i ? "1px solid var(--hair)" : 0 }}>
                <time style={{ color: "var(--text3)" }}>{t}</time>
                <div>
                  {what}
                  <br />
                  <b style={{ fontWeight: 500, color }}>{code}</b>
                  <span style={{ display: "block", color: "var(--text3)" }}>{h}</span>
                </div>
              </li>
            ))}
          </ol>
        </Panel>
      </div>
    </>
  );
}
