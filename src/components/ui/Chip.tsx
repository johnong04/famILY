import type { ReactNode } from "react";
import type { Verdict } from "@/lib/contract";
import { Icon, type IconName } from "./Icon";

export type ChipTone = "hold" | "allow" | "block" | "neutral";

const DEFAULT_ICON: Record<ChipTone, IconName> = {
  hold: "pause",
  allow: "check",
  block: "x",
  neutral: "clock",
};

/** Verdict chip. Always word + icon: colour is never the only signal. `tag` is the smaller table variant. */
export function Chip({
  tone = "neutral",
  icon,
  tag,
  children,
}: {
  tone?: ChipTone;
  icon?: IconName;
  tag?: boolean;
  children: ReactNode;
}) {
  return (
    <span className={`chip ${tone === "neutral" ? "" : tone}${tag ? " tag" : ""}`.trim()}>
      <Icon name={icon ?? DEFAULT_ICON[tone]} />
      {children}
    </span>
  );
}

/** Contract verdict to chip tone: allow = allow, confirm/hold = hold, block = block. */
export function toneForVerdict(v: Verdict): ChipTone {
  return v === "allow" ? "allow" : v === "block" ? "block" : "hold";
}
