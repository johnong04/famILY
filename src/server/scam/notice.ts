// The family's scam notice. It is written after a verdict, never into one: this module takes a
// finished decision (or none), finds nothing to change, and only adds a card for the family to read.
// A turn that the model answered with a non-money action still lands here, which is the gap it fills.

import type { Decision } from "@/server/contract";
import { demoNow } from "@/server/bank/clock";
import { attributedAsk, scamSignalIn } from "@/server/policy/engine";
import { chooseScamClassifier, tipFor, type ScamClassifier, type ScamType } from "./classify";

export interface ScamNotice {
  id: string;
  at: string;
  sessionId: string;
  type: ScamType | null;
  label: string;
  summary: string;
  advice: string;
  /** The held decision this tip sits beside, when the turn produced one. */
  approvalId: string | null;
}

const KEEP = 20;
let seq = 0;
let notices: ScamNotice[] = [];
let classifier: ScamClassifier | null = null;

/** Test seam and nothing else: production always goes through chooseScamClassifier(). */
export function useScamClassifier(next: ScamClassifier | null): void {
  classifier = next;
}

export function resetNotices(): void {
  notices = [];
  seq = 0;
  classifier = null;
}

export function listNotices(): ScamNotice[] {
  return [...notices];
}

/**
 * A notice raised by something other than a scam-shaped turn: a bill that names another account.
 * Same card, same read-only guarantee — it cannot change a verdict because the verdict is already
 * final by the time anything calls this.
 */
export function raiseNotice(input: {
  sessionId: string;
  label: string;
  summary: string;
  advice: string;
  approvalId: string | null;
  at?: string;
}): ScamNotice {
  const notice: ScamNotice = {
    id: `n_${++seq}`,
    at: input.at ?? demoNow(),
    sessionId: input.sessionId,
    type: null,
    label: input.label,
    summary: input.summary,
    advice: input.advice,
    approvalId: input.approvalId,
  };
  notices = [notice, ...notices].slice(0, KEEP);
  return notice;
}

/**
 * Called once per family-facing turn, after the decision is final. Returns the notice it raised, or
 * null. Never throws: a classifier or a model failing must not cost the parent their payment.
 */
export async function watch(
  sessionId: string,
  text: string,
  decision: Decision | null,
  now: string = demoNow(),
): Promise<ScamNotice | null> {
  try {
    const triggered =
      scamSignalIn(text) !== null || attributedAsk(text) || decision?.reasonCode === "HOLD_SCAM_SIGNAL";
    if (!triggered) return null;

    const read = await (classifier ?? chooseScamClassifier())(text);
    const type = read?.type ?? null;
    const tip = tipFor(type);
    const notice: ScamNotice = {
      id: `n_${++seq}`,
      at: now,
      sessionId,
      type,
      label: tip.label,
      summary: read?.summary ?? "Someone asked for money in a way scammers often use.",
      advice: tip.advice,
      approvalId: decision?.id ?? null,
    };
    notices = [notice, ...notices].slice(0, KEEP);
    return notice;
  } catch {
    return null;
  }
}
