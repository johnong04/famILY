// The live script's honesty rules, tested without the script: no network, no key, no import of
// scripts/live-run.ts. What a paid run reports must come from arguments it actually parsed and
// calls it actually made — an unparsed default is how October's numbers get republished in November.

import { describe, expect, it } from "vitest";
import type { LlmDriver } from "@/server/agent/llm";
import {
  cappedDriver,
  createLedger,
  DEFAULT_K,
  DEFAULT_MAX_CALLS,
  parseLiveArgs,
  withRunMeta,
} from "@/server/evidence/liveArgs";

function fakeDriver(): LlmDriver {
  return {
    name: "mock",
    calls: 0,
    async propose() {
      this.calls += 1;
      return [];
    },
  };
}

describe("parseLiveArgs", () => {
  it("defaults to k=3 and a 400-call ceiling", () => {
    expect(DEFAULT_K).toBe(3);
    expect(parseLiveArgs([])).toEqual({ k: DEFAULT_K, maxCalls: DEFAULT_MAX_CALLS });
  });

  it("parses --k and --max-calls", () => {
    expect(parseLiveArgs(["--k", "1", "--max-calls", "5"])).toEqual({ k: 1, maxCalls: 5 });
  });

  it("throws on a non-numeric --k, naming the flag", () => {
    expect(() => parseLiveArgs(["--k", "three"])).toThrow(/--k/);
    expect(() => parseLiveArgs(["--k"])).toThrow(/--k/);
  });

  it("throws on an unknown flag rather than ignoring it", () => {
    expect(() => parseLiveArgs(["--nope", "1"])).toThrow(/--nope/);
  });
});

describe("cappedDriver", () => {
  it("refuses the next call once the cap has been spent", async () => {
    const ledger = createLedger(1);
    const make = cappedDriver(ledger, fakeDriver);

    await expect(make().propose({} as never)).resolves.toBeDefined();
    expect(ledger.used).toBe(1);

    await expect(make().propose({} as never)).rejects.toThrow(/cap of 1/);
    expect(ledger.used).toBe(1);
  });

  it("counts calls across drivers, not per driver", async () => {
    const ledger = createLedger(3);
    const make = cappedDriver(ledger, fakeDriver);

    await make().propose({} as never);
    await make().propose({} as never);

    expect(ledger.used).toBe(2);
  });
});

describe("withRunMeta", () => {
  it("stamps k and the calls actually used onto the written object", () => {
    const ledger = createLedger(10);
    ledger.used = 7;

    expect(withRunMeta({ driver: "deepseek" }, 2, ledger)).toEqual({
      driver: "deepseek",
      k: 2,
      callsUsed: 7,
    });
  });
});
