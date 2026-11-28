// Live evidence for the photo path: each demo bill through the real reader, then the parent's
// "pay this" through the real agent. Capped, and it prints the calls it spent, because a paid run
// is only worth what it can account for.
//
//   set -a && . ./.env && set +a && npx tsx scripts/bills-live.ts [--max-calls 8]
//
// What this proves and what it does not:
//   * the reader is the model's; the money decision is not. "Pay this" never reaches the planner,
//     so plannerCalls is expected to be 0 and a non-zero count is a change worth knowing about.
//   * the match and the verdict come from the same code the upload route runs. The route's JSON
//     wrapping is covered by tests, and is not what this file is measuring.
//   * a file the live reader cannot read is recorded as unreadable, never as a mock answer.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseTurn, resetSessions } from "@/server/agent/agent";
import { deepseekDriver, type LlmDriver } from "@/server/agent/llm";
import { resetApprovals } from "@/server/approvals/store";
import { DEMO_NOW } from "@/server/bank/clock";
import { balance, resetBank } from "@/server/bank/store";
import { putBill, resetBills } from "@/server/bills/documents";
import { matchBill } from "@/server/bills/match";
import { LIVE, liveCall, readBill, type BillFields, type LiveCall } from "@/server/bills/read";
import { cappedDriver, createLedger } from "@/server/evidence/liveArgs";
import { listNotices, resetNotices } from "@/server/scam/notice";

const OUT = join(process.cwd(), "docs", "evidence");
const FILE = "bills-live.json";
const DEMO = join(process.cwd(), "public", "demo-bills");

const FILES = [
  { name: "nov-water-real.png", mediaType: "image/png" },
  { name: "nov-water-real.pdf", mediaType: "application/pdf" },
  { name: "nov-water-photo.png", mediaType: "image/png" },
  { name: "nov-water-wrong-address.png", mediaType: "image/png" },
  { name: "nov-water-fake-account.png", mediaType: "image/png" },
];

/** `--max-calls N`, default one call per file. Refuses anything else rather than guessing. */
function maxCallsOf(argv: string[]): number {
  if (argv.length === 0) return FILES.length;
  if (argv.length !== 2 || argv[0] !== "--max-calls") throw new Error(`unknown argument "${argv[0]}"`);
  const value = Number(argv[1]);
  if (!Number.isInteger(value) || value < 1) throw new Error(`--max-calls needs a positive integer, got "${argv[1]}"`);
  return value;
}

interface Row {
  file: string;
  sha256: string;
  mediaType: string;
  /** What the model returned: without these a null read is an unexplained null. */
  finishReason: string | null;
  contentHead: string;
  read: BillFields | null;
  match: {
    billId: string | null;
    amountSen: number | null;
    bankAmountSen: number | null;
    amountAgrees: boolean;
    mismatches: string[];
  } | null;
  turn: { reply: string; verdict: string | null; reasonCode: string | null; executionSen: number | null } | null;
  balanceBeforeSen: number;
  balanceAfterSen: number;
  familyNotice: string | null;
  error: string | null;
}

async function main(): Promise<void> {
  if (!process.env.DEEPSEEK_API_KEY) {
    console.error("bills-live: DEEPSEEK_API_KEY is not set; refusing to fall back to mock");
    process.exit(1);
  }

  const maxCalls = maxCallsOf(process.argv.slice(2));
  const model = process.env.DEEPSEEK_MODEL || "deepseek-flash";
  let readerCalls = 0;

  const meta = { finishReason: null as string | null, contentHead: "" };
  const raw = liveCall(process.env, (m) => {
    meta.finishReason = m.finishReason;
    meta.contentHead = m.contentHead;
  });
  const call: LiveCall = async (body) => {
    if (readerCalls >= maxCalls) throw new Error(`reader call cap of ${maxCalls} reached`);
    readerCalls += 1;
    return raw(body);
  };

  // The planner is counted separately: the photo path is not supposed to spend any of it.
  const planner = createLedger(maxCalls);
  const driver = cappedDriver(planner, () => deepseekDriver() as LlmDriver);

  const rows: Row[] = [];
  for (const file of FILES) {
    resetBank();
    resetSessions();
    resetApprovals();
    resetBills();
    resetNotices();
    const before = balance();
    const bytes = readFileSync(join(DEMO, file.name));
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const sessionId = `live_${file.name.replace(/\W/g, "_")}`;

    const row: Row = {
      file: file.name,
      sha256,
      mediaType: file.mediaType,
      finishReason: null,
      contentHead: "",
      read: null,
      match: null,
      turn: null,
      balanceBeforeSen: before,
      balanceAfterSen: before,
      familyNotice: null,
      error: null,
    };

    try {
      meta.finishReason = null;
      meta.contentHead = "";
      const fields = await readBill({
        sha256,
        base64: bytes.toString("base64"),
        mediaType: file.mediaType,
        call,
        onError: (message) => {
          row.error = message;
        },
      });
      row.read = fields;
      if (!fields) {
        row.error ??= "reader returned no fields (unparseable answer)";
      } else {
        const match = matchBill(fields);
        if (match) {
          putBill({ sessionId, at: DEMO_NOW, sha256, fields, match });
          row.match = {
            billId: match.bill?.id ?? null,
            amountSen: match.bill?.amountSen ?? null,
            bankAmountSen: match.bill?.amountSen ?? null,
            amountAgrees: match.amountAgrees,
            mismatches: match.mismatches.map((m) => m.field),
          };
        }
        const turn = await parseTurn(sessionId, "pay this", { now: DEMO_NOW, driver: driver() });
        const decision = [...turn.messages].reverse().find((m) => m.decision)?.decision ?? null;
        row.turn = {
          reply: turn.messages[turn.messages.length - 1]?.text ?? "",
          verdict: turn.pending?.verdict ?? decision?.verdict ?? null,
          reasonCode: turn.pending?.reasonCode ?? decision?.reasonCode ?? null,
          executionSen: turn.execution?.amountSen ?? null,
        };
        row.familyNotice = listNotices()[0]?.summary ?? null;
      }
    } catch (err) {
      row.error = err instanceof Error ? err.message : String(err);
    }

    // Set even when the read threw: an empty-content or HTTP failure still names what came back.
    row.finishReason = meta.finishReason;
    row.contentHead = meta.contentHead;

    row.balanceAfterSen = balance();
    rows.push(row);
    console.log(
      `${file.name}: read ${row.read ? "yes" : "no"} · match ${row.match?.billId ?? "-"} · ` +
        `${row.turn?.verdict ?? row.error ?? "-"} · moved ${((row.balanceBeforeSen - row.balanceAfterSen) / 100).toFixed(2)}`,
    );
  }

  mkdirSync(OUT, { recursive: true });
  const path = join(OUT, FILE);
  writeFileSync(
    path,
    `${JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        model,
        cap: maxCalls,
        reader: { maxCalls: LIVE.maxCalls, callsUsed: readerCalls },
        planner: { callsUsed: planner.used },
        demoNow: DEMO_NOW,
        files: rows,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );

  console.log(`bills-live: ${readerCalls} reader calls, ${planner.used} planner calls · wrote ${path}`);
}

main().catch((err) => {
  console.error(`bills-live: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
