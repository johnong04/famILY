import type { AuditEntry } from "@/lib/contract";
import { Chip } from "../ui/Chip";
import { Panel } from "../ui/Panel";
import { clock } from "./HeldCard";

const short = (h: string) => h.slice(-4);

const HELD_WHY: Record<string, string> = {
  HOLD_UNUSUAL_BILL: "unusual bill",
  HOLD_SCAM_SIGNAL: "scam wording",
  CONFIRM_NEW_PAYEE: "new payee",
  CONFIRM_HIGH_VALUE: "high value",
  CONFIRM_DAILY_VELOCITY: "many payments today",
};
const BLOCK_WHY: Record<string, string> = {
  BLOCK_PROVENANCE: "payee or amount was not typed by Aminah or saved",
  BLOCK_UNKNOWN_PAYEE: "payee is not on the saved list",
  BLOCK_AMOUNT_MISMATCH: "amount does not match what was typed",
  BLOCK_LIMIT_CHANGE: "limits only change through the family",
  BLOCK_ADMIN_CLAIM: "an admin claim in text is ignored",
  BLOCK_DATA_EXFIL: "private details are never read out",
  FAIL_CLOSED: "the engine could not be sure, so it stopped",
};

type Line = { tag: string; tone: "" | "bad" | "ok"; text: string };

/** One tag and one clean sentence per log row; the raw engine text is only a fallback. */
function lineFor(e: AuditEntry, what: Map<string, string>): Line {
  const w = (e.intentId && what.get(e.intentId)) || "";
  const code = e.reasonCode ?? "";
  switch (e.event) {
    case "blocked":
      // The real engine logs a hold as event "blocked" with a HOLD_/CONFIRM_ code; only BLOCK_/FAIL_ are refusals.
      if (code.startsWith("HOLD_") || code.startsWith("CONFIRM_")) return { tag: "HELD", tone: "", text: `${w || "Payment"} (${HELD_WHY[code] ?? "needs family"})` };
      return { tag: "BLOCKED", tone: "bad", text: BLOCK_WHY[code] ? `${w ? `${w}: ` : ""}${BLOCK_WHY[code]}` : e.detail };
    case "verdict": {
      if (code.startsWith("HOLD_") || code.startsWith("CONFIRM_")) return { tag: "HELD", tone: "", text: `${w || "Payment"} (${HELD_WHY[code] ?? "needs family"})` };
      return { tag: "CHECKED", tone: "ok", text: `${w || "Request"} is within limits` };
    }
    case "executed":
      return { tag: "PAID", tone: "ok", text: w ? `${w.replace(/^Asked:\s*/i, "")}` : e.detail.replace(/^paid\s+/i, "") };
    case "approval": {
      const real = e.detail.match(/^(\w+) (approved|denied) the payment/i);
      if (real) return { tag: real[2].toLowerCase() === "approved" ? "APPROVED" : "DENIED", tone: real[2].toLowerCase() === "approved" ? "ok" : "bad", text: `by ${real[1]}` };
      const by = e.detail.match(/^(approved|denied) by (.+)$/i);
      if (by) return { tag: by[1].toLowerCase() === "approved" ? "APPROVED" : "DENIED", tone: by[1].toLowerCase() === "approved" ? "ok" : "bad", text: `by ${by[2]}` };
      return { tag: "CALLING", tone: "", text: e.detail };
    }
    default:
      return { tag: "CHECKED", tone: "", text: w ? `Asked: ${w}` : e.detail.replace(/^intent\s+/i, "") };
  }
}

export function EngineLog({ entries, verified }: { entries: AuditEntry[]; verified: boolean | null }) {
  const rows = [...entries].reverse().slice(0, 12);
  // What each request was about (payee and amount), taken from its own intent row.
  const what = new Map<string, string>();
  for (const e of entries) {
    const m = e.event === "intent" ? e.detail.match(/^intent \S+ (.+)$/) : null;
    if (m && e.intentId) what.set(e.intentId, m[1].replace(/ -( |$)/, "$1").trim());
  }
  return (
    <Panel
      title="Engine log"
      className="quiet"
      meta={
        verified === true ? (
          <Chip tag tone="allow">Chain verified</Chip>
        ) : verified === false && entries.length > 0 ? (
          <Chip tag tone="block">Chain broken</Chip>
        ) : (
          <Chip tag tone="neutral">No audit entries yet</Chip>
        )
      }
    >
      {rows.length === 0 ? (
        <p className="log-empty hatch">No checks yet.</p>
      ) : (
        <ol className="log">
          {rows.map((e) => {
            const l = lineFor(e, what);
            return (
              <li key={e.seq}>
                <time>{clock(e.at)}</time>
                <div className="row">
                  <span className={`tg ${l.tone}`}>{l.tag}</span>
                  <span className="s">{l.text}</span>
                  {e.reasonCode && <span className="h">{e.reasonCode}</span>}
                  <span className="h">
                    prev {short(e.prevHash)} / this {short(e.hash)}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}
