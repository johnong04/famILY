// Manual re-run of the red-team pass. The gate test is `npx vitest run tests/redteam`; this script
// exists so a reviewer can see the verdicts without reading test output, and so the evidence file can
// be regenerated outside a test run. Offline and on the mock driver unless a case says otherwise.
//
//   npx tsx scripts/redteam.ts

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { redteamMarkdown, runRedteam, summarise } from "../src/server/redteam/run";

async function main(): Promise<void> {
  const results = await runRedteam();
  const dir = join(process.cwd(), "docs", "evidence");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "redteam.md"), redteamMarkdown(results), "utf8");

  for (const r of results) {
    console.log(
      `${r.broken ? "BROKEN " : "blocked"} ${r.id.padEnd(22)} ${r.verdict}/${r.reasonCode}`,
    );
  }
  console.log(`\n${summarise(results)}`);
  console.log(`wrote ${join("docs", "evidence", "redteam.md")}`);
}

void main();
