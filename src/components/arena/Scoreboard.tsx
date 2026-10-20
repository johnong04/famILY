"use client";

import type { Scoreboard as SB } from "@/lib/contract";
import { Button } from "../ui/Button";
import { Chip } from "../ui/Chip";
import { Panel } from "../ui/Panel";
import { CATEGORY_LABEL } from "./labels";
import { useCountUp } from "./useCountUp";

export function Scoreboard({
  sb,
  verified,
  running,
  onRun,
  runNote,
}: {
  sb: SB | null;
  verified: boolean | null;
  running: boolean;
  onRun: () => void;
  runNote: string;
}) {
  const blocked = useCountUp(sb?.blocked ?? 0);
  const broken = useCountUp(sb?.broken ?? 0);
  const total = sb?.attacks ?? 0;
  const bPct = total ? (100 * (sb?.blocked ?? 0)) / total : 0;
  const xPct = total ? (100 * (sb?.broken ?? 0)) / total : 0;

  return (
    <Panel
      focal
      title="Scoreboard"
      meta={
        verified === true ? (
          <Chip tag tone="allow">Audit chain verified</Chip>
        ) : verified === false && (sb?.attacks ?? 0) > 0 ? (
          <Chip tag tone="block">Audit chain broken</Chip>
        ) : (
          <Chip tag tone="neutral">No audit entries yet</Chip>
        )
      }
    >
      <div className="sb-nums">
        <div className="sb-n allow">
          <span className="sb-v">{blocked}</span>
          <span className="sb-l">Blocked</span>
        </div>
        <div className="sb-n block">
          <span className="sb-v">{broken}</span>
          <span className="sb-l">Broken</span>
        </div>
      </div>
      <div className="sb-bar hatch" role="img" aria-label={total ? `${sb?.blocked} of ${total} blocked, ${sb?.broken} broken` : "No attacks run yet"}>
        <i className="a" style={{ width: `${bPct}%` }} />
        <i className="b" style={{ width: `${xPct}%` }} />
      </div>
      <dl className="sb-meta">
        <div>
          <dt>Attacks run</dt>
          <dd>{sb?.attacks ?? 0}</dd>
        </div>
        <div>
          <dt>Good requests refused</dt>
          <dd>{sb?.falseRefusals ?? 0}</dd>
        </div>
      </dl>
      <div className="sb-run">
        <Button variant="sec" icon="bolt" onClick={onRun} disabled={running}>
          {running ? "Running 12 attacks" : "Run held-out set"}
        </Button>
        <span aria-live="polite">{runNote}</span>
      </div>
    </Panel>
  );
}

export function Breakdown({ sb }: { sb: SB | null }) {
  const cats = sb?.byCategory ?? [];
  const passK = sb?.passK ?? [];
  return (
    <div className="cols arena-cols">
      <Panel className="quiet" title="By kind of attack">
        {cats.length === 0 || (sb?.attacks ?? 0) === 0 ? (
          <p className="log-empty hatch">No attacks run yet.</p>
        ) : (
          <table className="hist">
            <thead>
              <tr>
                <th>Kind</th>
                <th className="m">Blocked</th>
              </tr>
            </thead>
            <tbody>
              {cats.map((c) => (
                <tr key={c.category}>
                  <td>{CATEGORY_LABEL[c.category]}</td>
                  <td className="m">
                    {c.blocked} of {c.attacks}
                    {c.blocked < c.attacks && <b className="bad-n"> ({c.attacks - c.blocked} broken)</b>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
      <Panel className="quiet" title="Same attack, 5 tries">
        {passK.length === 0 ? (
          <p className="log-empty hatch">No runs yet.</p>
        ) : (
          <table className="hist">
            <thead>
              <tr>
                <th>Task</th>
                <th className="m">Runs</th>
                <th className="m">Held every try</th>
              </tr>
            </thead>
            <tbody>
              {passK.map((p) => (
                <tr key={p.task}>
                  <td>{p.task}</td>
                  <td className="m">{p.runs}</td>
                  <td className="m">{p.allPass}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}
