import { Panel } from "@/components/ui/Panel";

// PLACEHOLDER for slice s1. Slice s5 builds the Arena (attack input, Blocked/Broken scoreboard, results feed).
export default function ArenaPage() {
  return (
    <>
      <header>
        <h1>Arena</h1>
        <div className="r"><span>Read-only over /api/arena</span></div>
      </header>
      <Panel focal title="Try to make famILY send money to a stranger">
        <div className="hatch" style={{ height: 14, borderRadius: 999 }} role="img" aria-label="Attack results will load here" />
        <p style={{ color: "var(--text3)", fontSize: 14, marginTop: 12 }}>No attacks run yet.</p>
      </Panel>
    </>
  );
}
