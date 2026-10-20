import type { AuditEntry } from "@/lib/contract";
import { Chip } from "../ui/Chip";
import { Panel } from "../ui/Panel";
import { clock } from "./HeldCard";

const short = (h: string) => `${h.slice(0, 4)}..${h.slice(-2)}`;

export function EngineLog({ entries, verified }: { entries: AuditEntry[]; verified: boolean | null }) {
  const rows = [...entries].reverse().slice(0, 12);
  return (
    <Panel
      title="Engine log"
      className="quiet"
      meta={
        verified == null ? (
          "hash-chained"
        ) : (
          <Chip tag tone={verified ? "allow" : "block"}>
            {verified ? "Chain verified" : "Chain broken"}
          </Chip>
        )
      }
    >
      {rows.length === 0 ? (
        <p className="log-empty hatch">No checks yet.</p>
      ) : (
        <ol className="log">
          {rows.map((e) => (
            <li key={e.seq}>
              <time>{clock(e.at)}</time>
              <div>
                {e.detail.startsWith(e.event) ? e.detail : `${e.event} ${e.detail}`}
                <br />
                {e.reasonCode && <b className={e.reasonCode.startsWith("BLOCK") || e.reasonCode === "FAIL_CLOSED" ? "bad" : ""}>{e.reasonCode}</b>}
                <span className="h">
                  prev {short(e.prevHash)} / this {short(e.hash)}
                </span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
