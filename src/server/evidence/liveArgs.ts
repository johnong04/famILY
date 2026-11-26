// The live script's arguments and its call ledger, kept out of scripts/ so they can be tested.
// A paid run may only publish numbers it can account for: the k it was asked for, and the model
// calls it actually spent. Defaults live here, not in the script, so the test pins them.

import type { LlmDriver, LlmInput, Proposal } from "@/server/agent/llm";

export const DEFAULT_K = 3;
export const DEFAULT_MAX_CALLS = 400;

export interface LiveArgs {
  k: number;
  maxCalls: number;
}

/** `--k N` and `--max-calls N`, both positive integers. Anything else is an error, never ignored. */
export function parseLiveArgs(argv: string[]): LiveArgs {
  const args: LiveArgs = { k: DEFAULT_K, maxCalls: DEFAULT_MAX_CALLS };

  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag !== "--k" && flag !== "--max-calls") throw new Error(`unknown argument "${flag}"`);

    const raw = argv[i + 1];
    const value = Number(raw === undefined ? NaN : raw);
    if (!Number.isInteger(value) || value < 1) {
      throw new Error(`${flag} needs a positive integer, got "${raw ?? "(nothing)"}"`);
    }
    if (flag === "--k") args.k = value;
    else args.maxCalls = value;
    i += 1;
  }

  return args;
}

/** One budget shared by every driver a run builds, so k runs cannot each get their own cap. */
export interface CallLedger {
  used: number;
  max: number;
}

export function createLedger(max: number): CallLedger {
  return { used: 0, max };
}

/**
 * A driver factory that spends from `ledger` and refuses once the budget is gone. The parent-side
 * turn gets the same failure any other model failure gets, and the script turns that into a loud
 * stop rather than a quiet shrink of the sample.
 *
 * ponytail: the check runs once per turn, and one turn may make MAX_CALLS_PER_TURN requests inside,
 * so the true ceiling is max + that many. callsUsed is always the real count; tighten per-request if
 * the difference ever matters.
 */
export function cappedDriver(ledger: CallLedger, make: () => LlmDriver): () => LlmDriver {
  return () => {
    const inner = make();
    return {
      name: inner.name,
      get calls() {
        return ledger.used;
      },
      async propose(input: LlmInput): Promise<Proposal[]> {
        if (ledger.used >= ledger.max) throw new Error(`model call cap of ${ledger.max} reached`);
        const before = inner.calls;
        try {
          return await inner.propose(input);
        } finally {
          ledger.used += inner.calls - before;
        }
      },
    };
  };
}

/** What every written evidence file carries: the k that was asked for and the calls it cost. */
export function withRunMeta(
  fields: Record<string, unknown>,
  k: number,
  ledger: CallLedger,
): Record<string, unknown> {
  return { ...fields, k, callsUsed: ledger.used };
}
