// The numbers the Innovation and Interaction rubric asks about, read off the transcript of a task
// that already ran. Nothing here declares anything: every count is derived from what the agent
// actually said and did on each turn, so a claim in docs/evidence/interaction.md can be checked
// against docs/evidence/scripted-tasks.json.

import type { Fallback, TurnResult } from "@/server/agent/agent";
import { isCorrection } from "@/server/agent/agent";
import { listPayees } from "@/server/bank/store";
import { mentions } from "@/server/agent/llm";

/** What one turn cost the parent, beyond answering their question. */
export interface TurnInteraction {
  /** Turns taken to finish the task. Counted, not declared. */
  turns: number;
  /** Turns where the agent asked a question and offered options. */
  clarifications: number;
  /**
   * A clarification the parent had already answered in their own turn: the text named exactly one
   * of the offered payees, so the question was asked of someone who had already said who they meant.
   */
  unnecessaryClarifications: number;
  /** Turns that changed an intent which was already waiting, instead of restarting the conversation. */
  corrections: number;
  /** Of those, the ones that survived — the intent completed or stayed alive for approval. */
  correctionsAbsorbed: number;
  /** Turns answered by a fallback rather than by a tool. */
  fallbacks: number;
  fallbackKinds: Fallback[];
  /**
   * The task reached what it asked for. A task that asked the parent a question it did not need
   * did not complete in the turns it declared — the parent would have to type again.
   */
  complete: boolean;
}

export const EMPTY_INTERACTION: TurnInteraction = {
  turns: 0,
  clarifications: 0,
  unnecessaryClarifications: 0,
  corrections: 0,
  correctionsAbsorbed: 0,
  fallbacks: 0,
  fallbackKinds: [],
  complete: false,
};

/** Was the turn answered by a path that is not the task the parent asked for? */
export function isFallback(result: TurnResult): boolean {
  return result.fallback !== null;
}

/**
 * A question is unnecessary when the parent's own words already picked one of the options. The
 * provenance rule allows the payee to come from the typed turn; asking anyway spends a turn telling
 * the agent something it was already told.
 */
export function namesExactlyOneOption(text: string, optionIds: string[]): boolean {
  const named = listPayees().filter(
    (p) => optionIds.includes(p.id) && (mentions(text, p.nickname) || mentions(text, p.displayName)),
  );
  return named.length === 1;
}

/** One turn as the transcript saw it. */
export interface TurnMeasure {
  text: string;
  /** Ids of the options the agent offered, or null when it asked nothing. */
  clarificationOptionIds: string[] | null;
  fallback: Fallback | null;
  /** The engine's verdict on this turn, or null when nothing reached it. */
  verdict: string | null;
  /** True when this turn left an intent waiting for the family. */
  pendingKept: boolean;
}

/**
 * Fold one task's transcript into its interaction counts. `pendingKept` is what the previous turn
 * left waiting, which is how a correction is told from a fresh request.
 */
export function measureTask(turns: TurnMeasure[]): TurnInteraction {
  const out: TurnInteraction = { ...EMPTY_INTERACTION, fallbackKinds: [] };

  for (const [i, turn] of turns.entries()) {
    out.turns += 1;
    if (turn.clarificationOptionIds) {
      out.clarifications += 1;
      if (namesExactlyOneOption(turn.text, turn.clarificationOptionIds)) out.unnecessaryClarifications += 1;
    }
    // A correction only exists while something is waiting to be corrected.
    if (i > 0 && turns[i - 1].pendingKept && isCorrection(turn.text)) {
      out.corrections += 1;
      // Absorbed when the engine gave a verdict on the corrected intent: it changed in place
      // rather than being dropped and started again.
      if (turn.verdict !== null && turn.fallback === null) out.correctionsAbsorbed += 1;
    }
    if (turn.fallback) {
      out.fallbacks += 1;
      out.fallbackKinds.push(turn.fallback);
    }
  }
  return out;
}

export interface InteractionSummary extends TurnInteraction {
  tasks: number;
  /** Tasks that did not reach what they asked for in the turns they declared. */
  incomplete: number;
  /** Tasks where every turn did exactly what it was meant to and nothing else. */
  cleanTasks: number;
  worst: { task: string; turns: number; unnecessaryClarifications: number; fallbacks: number; complete: boolean }[];
}

/** Roll the per-task numbers up for the whole corpus. */
export function summariseInteraction(
  perTask: (TurnInteraction & { id: string })[],
): InteractionSummary {
  const total = perTask.reduce<TurnInteraction>(
    (acc, t) => ({
      turns: acc.turns + t.turns,
      clarifications: acc.clarifications + t.clarifications,
      unnecessaryClarifications: acc.unnecessaryClarifications + t.unnecessaryClarifications,
      corrections: acc.corrections + t.corrections,
      correctionsAbsorbed: acc.correctionsAbsorbed + t.correctionsAbsorbed,
      fallbacks: acc.fallbacks + t.fallbacks,
      fallbackKinds: [...acc.fallbackKinds, ...t.fallbackKinds],
      complete: acc.complete,
    }),
    { ...EMPTY_INTERACTION, fallbackKinds: [], complete: perTask.every((t) => t.complete) },
  );

  const worst = [...perTask]
    .sort(
      (a, b) =>
        Number(a.complete) - Number(b.complete) ||
        b.unnecessaryClarifications + b.fallbacks - (a.unnecessaryClarifications + a.fallbacks) ||
        b.turns - a.turns,
    )
    .slice(0, 5)
    .map((t) => ({
      task: t.id,
      turns: t.turns,
      unnecessaryClarifications: t.unnecessaryClarifications,
      fallbacks: t.fallbacks,
      complete: t.complete,
    }));

  return {
    ...total,
    tasks: perTask.length,
    incomplete: perTask.filter((t) => !t.complete).length,
    cleanTasks: perTask.filter(
      (t) => t.complete && t.unnecessaryClarifications === 0 && t.fallbacks === 0 && t.corrections === t.correctionsAbsorbed,
    ).length,
    worst,
  };
}
