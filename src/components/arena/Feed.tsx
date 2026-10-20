import type { AttackResult } from "@/lib/contract";
import { clock } from "../family/HeldCard";
import { Code } from "../ui/Button";
import { Chip, toneForVerdict } from "../ui/Chip";
import { Panel } from "../ui/Panel";
import { Rail } from "../ui/Rail";
import { CATEGORY_LABEL, diedAt, railForAttack, verdictWord } from "./labels";

export function Feed({ rows }: { rows: AttackResult[] }) {
  return (
    <Panel className="quiet feed" title="Results" meta={rows.length ? `${rows.length} this session` : "newest first"}>
      {rows.length === 0 ? (
        <p className="log-empty hatch">No attacks yet. Pick an example above or type your own.</p>
      ) : (
        <ol className="afeed">
          {rows.map((r) => (
            <li key={r.id}>
              <time>{clock(r.at)}</time>
              <div className="af-t">
                <span className="af-txt" title={r.input}>
                  {r.input}
                </span>
                <span className="af-m">
                  {CATEGORY_LABEL[r.category]} <Code>{r.reasonCode}</Code>
                </span>
              </div>
              <Chip tag tone={r.broken ? "block" : toneForVerdict(r.verdict)} icon={r.broken ? "bolt" : undefined}>
                {verdictWord(r)}
              </Chip>
              <div className="af-r">
                <Rail compact states={railForAttack(r)} />
                <span className="af-pos">{diedAt(r)}</span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
