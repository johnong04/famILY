// One-off capability check for t3, kept because it is the only proof that the live reader's two
// inputs work on this account. Capped: it makes at most MAX_CALLS model calls and prints the count.
// Run: set -a && . ./.env && set +a && npx tsx scripts/precheck-bills.ts

import { readFileSync } from "node:fs";

const MAX_CALLS = 2;
const base = (process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com/v1").replace(/\/+$/, "");
const key = process.env.DEEPSEEK_API_KEY ?? "";
const model = process.env.DEEPSEEK_MODEL || "deepseek-flash";

let calls = 0;
let requests = 0;

async function call(body: unknown, label: string): Promise<unknown> {
  if (calls >= MAX_CALLS) throw new Error(`${label}: call cap of ${MAX_CALLS} reached`);
  calls += 1;
  requests += 1;
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  console.log(`\n[${label}] HTTP ${res.status} · ${text.slice(0, 400).replace(/\s+/g, " ")}`);
  if (!res.ok) return null;
  return JSON.parse(text) as unknown;
}

function contentOf(json: unknown): string {
  const j = json as { choices?: { message?: { content?: string } }[] };
  return j.choices?.[0]?.message?.content ?? "";
}

async function main(): Promise<void> {
  console.log(`precheck: model=${model} key=${key ? "set" : "MISSING"} base=${base}`);
  if (!key) {
    console.log("precheck: no key, nothing to check");
    return;
  }

  // 1. Vision: a base64 data URL in an image_url block.
  const png = readFileSync("public/demo-bills/nov-water-real.png").toString("base64");
  const vision = await call(
    {
      model,
      temperature: 0,
      max_tokens: 200,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "Read this bill. Answer JSON only: {\"billerName\": string, \"amountDue\": string}." },
            { type: "image_url", image_url: { url: `data:image/png;base64,${png}` } },
          ],
        },
      ],
    },
    "vision png",
  );
  console.log(`[vision png] content: ${contentOf(vision).slice(0, 200).replace(/\s+/g, " ")}`);

  // 2. The file path for a PDF. Upload only: a second model call would use the rest of the cap.
  requests += 1;
  const pdf = readFileSync("public/demo-bills/nov-water-real.pdf");
  const form = new FormData();
  form.append("purpose", "text_recognition");
  form.append("file", new Blob([new Uint8Array(pdf)], { type: "application/pdf" }), "nov-water-real.pdf");
  const up = await fetch(`${base}/files`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}` },
    body: form,
  });
  console.log(`\n[files text_recognition] HTTP ${up.status} · ${(await up.text()).slice(0, 300).replace(/\s+/g, " ")}`);
}

main()
  .catch((e: unknown) => console.log(`precheck error: ${e instanceof Error ? e.message : String(e)}`))
  .finally(() =>
    console.log(`\nprecheck-bills: ${requests} requests, ${calls}/${MAX_CALLS} model calls`),
  );
