import { Money } from "@/components/ui/Money";
import { Panel } from "@/components/ui/Panel";

// PLACEHOLDER for slice s1. Slice s4 builds the money view (budgets, bills, spend) from /api/spend and /api/bills.
export default function MoneyPage() {
  return (
    <>
      <header>
        <h1>Money</h1>
        <div className="r">
          <span>Balance</span>
          <Money sen={482000} />
        </div>
      </header>
      <Panel title="Budgets" meta="October 2026">
        <div className="hatch" style={{ height: 14, borderRadius: 999 }} role="img" aria-label="Budgets will load here" />
        <p style={{ color: "var(--text3)", fontSize: 14, marginTop: 12 }}>Nothing to show yet.</p>
      </Panel>
    </>
  );
}
