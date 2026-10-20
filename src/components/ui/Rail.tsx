import type { Approval, Decision } from "@/lib/contract";
import { Icon } from "./Icon";

export type RailState = "done" | "hold" | "dead" | "pend";
export type RailStates = [RailState, RailState, RailState, RailState];
/** Evidence line under a node (checker view): what was seen at that step. */
export type RailEvidence = { title: string; sub?: string };

const LABELS = ["Asked", "Checked", "Family", "Paid"] as const;
const WORDS: Record<RailState, string> = { done: "done", hold: "held here", dead: "stopped here", pend: "not yet" };

/**
 * The verdict rail: Asked, Checked, Family, Paid. A node lights only when truly satisfied;
 * the model never lights one. `hold` pulses once every 2.4s (off under reduced motion).
 */
export function Rail({
  states,
  evidence,
  compact,
  size,
  className,
}: {
  states: RailStates;
  evidence?: [RailEvidence, RailEvidence, RailEvidence, RailEvidence];
  compact?: boolean;
  /** `hero` is for the one focal object per screen (held card, attack result): 56px nodes, 17px labels. */
  size?: "hero";
  className?: string;
}) {
  return (
    <ol className={`rail${compact ? " compact" : ""}${size === "hero" ? " hero" : ""}${className ? ` ${className}` : ""}`} aria-label="Payment progress">
      {LABELS.map((label, i) => {
        const s = states[i];
        return (
          <li key={label} className={s}>
            <span className="n">
              {s === "done" && <Icon name="check" />}
              {s === "hold" && <Icon name="pause" />}
              {s === "dead" && <Icon name="x" />}
            </span>
            {size === "hero" && s === "dead" ? "Stopped here" : label}
            <span className="sr-only">, {WORDS[s]}</span>
            {evidence && (
              <span className="ev">
                <b>{evidence[i].title}</b>
                {evidence[i].sub}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Rail positions for a decision at the moment it is made (no approval yet). */
export function railForDecision(d: Decision): RailStates {
  if (d.verdict === "block") return ["done", "dead", "pend", "pend"];
  if (d.verdict === "allow") return ["done", "done", "done", "done"];
  return ["done", "done", "hold", "pend"]; // confirm / hold wait for family
}

/** Rail positions for an approval at its current status. */
export function railForApproval(a: Approval): RailStates {
  switch (a.status) {
    case "approved":
      return ["done", "done", "done", "done"];
    case "denied":
      return ["done", "done", "dead", "pend"];
    case "expired":
      return ["done", "done", "dead", "pend"];
    default: // pending, call
      return ["done", "done", "hold", "pend"];
  }
}
