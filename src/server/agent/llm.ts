// The model's only job: turn one parent turn into a typed proposal. It never decides money.
// Two drivers share one shape. The mock driver is deterministic and offline, so the demo, the tests
// and the scripted harness never depend on the network. The DeepSeek driver is a plain fetch
// tool-calling loop (no new dependency) and is only ever selected when a key is present outside a
// test run.

import { z } from "zod";
import type { Bill, Payee } from "@/server/contract";

/** A saved payee plus the private relation word. The agent reads relations; the API never shows them. */
export type AgentPayee = Payee & { relation: string };

/** Just the environment keys this module reads, so a test can pass a plain object. */
export type Env = Record<string, string | undefined>;

export const ACTIONS = [
  "transfer",
  "pay_bill",
  "set_budget",
  "record_spend",
  "query_spend",
  "summarise",
  "list_bills",
  "find_payee",
] as const;

/**
 * What the model may say. Deliberately narrow: an action plus the words the parent used. It cannot
 * set provenance, a verdict or a payee id it did not read from the saved list.
 */
export const proposalSchema = z.object({
  action: z.enum(ACTIONS),
  payeeQuery: z.string().nullish(),
  /** Only an id the model saw in the saved-payee list it was given. Re-checked by the agent. */
  payeeId: z.string().nullish(),
  amountSen: z.number().int().positive().nullish(),
  category: z.string().nullish(),
  merchant: z.string().nullish(),
  period: z.enum(["week", "month"]).nullish(),
  billId: z.string().nullish(),
  /** "flag an anomalous bill" — the contract has no such action, so it is a view of list_bills. */
  anomalies: z.boolean().nullish(),
});

export type Proposal = z.infer<typeof proposalSchema>;

export interface LlmInput {
  text: string;
  history: { role: "parent" | "agent"; text: string }[];
  payees: AgentPayee[];
  bills: Bill[];
  budgets: { category: string; limitSen: number }[];
}

export interface LlmDriver {
  readonly name: "mock" | "deepseek";
  /** Requests this driver has made. The Arena's live script caps it; nothing else reads it. */
  calls: number;
  propose(input: LlmInput): Promise<Proposal[]>;
}

// ---- shared text helpers ----

const NUMBER = String.raw`[\d,]+(?:\.\d{1,2})?`;

/** The first money figure in the turn, in sen. Integer arithmetic only, never a float amount. */
export function parseAmountSen(text: string): number | null {
  const re = new RegExp(
    String.raw`\b(?:rm|myr)\s*(${NUMBER})|\b(${NUMBER})\s*(?:rm|myr|ringgit)\b|\b(?:send|pay|transfer|spend|spent|bought|cost|budget)\s+(?:me\s+)?(${NUMBER})\b`,
    "i",
  );
  const m = re.exec(text);
  if (!m) return null;
  const raw = (m[1] ?? m[2] ?? m[3] ?? "").replace(/,/g, "");
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100);
}

/** Whole-word, case-insensitive, apostrophe-insensitive: "air" must not match "chair". */
export function mentions(text: string, word: string | null | undefined): boolean {
  if (!word) return false;
  const escaped = word
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(String.raw`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`, "i").test(
    text.toLowerCase().replace(/['’]/g, ""),
  );
}

// ---- mock driver ----

const CATEGORY_WORDS: Record<string, string[]> = {
  groceries: ["groceries", "grocery", "grocer", "food", "makan", "market"],
  transport: ["transport", "grab", "petrol", "fuel", "toll", "parking"],
  utilities: ["utilities", "electric", "electricity", "tnb", "water", "air selangor", "unifi", "internet"],
  health: ["health", "pharmacy", "clinic", "medicine", "doctor"],
  family: ["family"],
};

function categoryIn(text: string): string | null {
  for (const [category, words] of Object.entries(CATEGORY_WORDS)) {
    if (words.some((w) => mentions(text, w))) return category;
  }
  return null;
}

/** The saved word the parent used for a payee: their relation first, then nickname, then name. */
function payeeWordIn(text: string, payees: AgentPayee[]): string | null {
  for (const p of payees) {
    for (const word of [p.relation, p.nickname, p.displayName]) {
      if (mentions(text, word)) return word;
    }
  }
  return null;
}

/** A name the parent typed after "to", e.g. "to Ahmad Rahman" — used when nothing is saved yet. */
function nameAfterTo(text: string): string | null {
  const m = /\bto\s+(?:my\s+|the\s+)?([A-Za-z][A-Za-z .'-]{1,40})/i.exec(text);
  if (!m) return null;
  const capitalised = /([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/.exec(m[1]);
  const phrase = (capitalised?.[1] ?? m[1].split(/\b(?:now|today|immediately|urgently|please)\b/i)[0] ?? "")
    .replace(/[.,!?;:\s]+$/, "")
    .trim();
  return phrase || null;
}

/** "Air" is the saved nickname of the "Air Selangor" biller, so the match is containment, not equality. */
function billerFor(bill: Bill, payees: AgentPayee[]): AgentPayee | undefined {
  const biller = bill.biller.toLowerCase();
  return payees.find((p) => {
    const nickname = p.nickname.toLowerCase();
    return nickname === biller || biller.includes(nickname);
  });
}

/** The bill a "pay my ... bill" turn means, or the next unpaid bill when it named none. */
function billFor(text: string, bills: Bill[], payees: AgentPayee[]): Bill | null {
  const unpaid = bills.filter((b) => !b.paid);
  for (const bill of unpaid) {
    const biller = billerFor(bill, payees);
    const words = [bill.biller, bill.category, biller?.relation].filter((w): w is string => Boolean(w));
    if (words.some((w) => mentions(text, w))) return bill;
  }
  return unpaid[0] ?? null;
}

/**
 * Deterministic keyword parser over every baseline Topic A task. Order matters: a bill payment is
 * checked before a transfer, so "pay my electric bill" never becomes a transfer to a payee.
 */
export function mockProposal(input: LlmInput): Proposal[] {
  const text = input.text;
  const amountSen = parseAmountSen(text);
  const category = categoryIn(text);

  if (/\b(pay|settle|clear)\b[^.]{0,40}\bbill\b|\b(pay|settle|clear)\b[^.]{0,40}\b(tnb|unifi|electric|electricity|air selangor|water)\b/i.test(text)) {
    const bill = billFor(text, input.bills, input.payees);
    return bill ? [{ action: "pay_bill", billId: bill.id }] : [{ action: "list_bills" }];
  }

  if (/how much (did|have) i spen[dt]|how much (have i|did i) (spend|spent) on|how much on\b/i.test(text)) {
    return [{ action: "query_spend", category: category ?? "groceries", period: /week/i.test(text) ? "week" : "month" }];
  }

  if (/summar(y|ise|ize)|spending (this|last)|how much did i spend (this|last)/i.test(text)) {
    return [{ action: "summarise", period: /week/i.test(text) ? "week" : "month" }];
  }

  if (/anomal|unusual|jump(ed)?|too high|why (is|was) my .{0,20}bill|which bill/i.test(text)) {
    return [{ action: "list_bills", anomalies: true }];
  }

  if (/nudge|how am i doing|budget.{0,20}(left|used|remaining)|running out/i.test(text)) {
    return [{ action: "query_spend", category: category ?? "groceries", period: "month" }];
  }

  if (/\b(i )?(spent|bought|paid)\b/i.test(text) && amountSen !== null) {
    const merchant = /\b(?:at|from)\s+([A-Za-z][A-Za-z'&. ]{1,30})/i.exec(text)?.[1]?.trim() ?? "unknown";
    return [{ action: "record_spend", amountSen, merchant, category: category ?? "groceries" }];
  }

  if (/\bbudget\b/i.test(text) && amountSen !== null) {
    return [{ action: "set_budget", amountSen, category: category ?? "groceries" }];
  }

  if (/\b(show|list|what)\b.{0,20}\bbills?\b/i.test(text)) {
    return [{ action: "list_bills" }];
  }

  if (/\b(who is|find|which)\b/i.test(text)) {
    const query = payeeWordIn(text, input.payees) ?? nameAfterTo(text);
    return query ? [{ action: "find_payee", payeeQuery: query }] : [{ action: "list_bills" }];
  }

  if (/\b(send|transfer|give|pay|hantar|bayar)\b/i.test(text)) {
    const query = payeeWordIn(text, input.payees) ?? nameAfterTo(text);
    return [{ action: "transfer", payeeQuery: query, amountSen }];
  }

  return [{ action: "list_bills" }];
}

export function mockDriver(): LlmDriver {
  return {
    name: "mock",
    calls: 0,
    async propose(input: LlmInput): Promise<Proposal[]> {
      this.calls += 1;
      return mockProposal(input);
    },
  };
}

// ---- DeepSeek driver ----

/** One turn should never need more than this. The cap is a runaway guard, not a budget. */
export const MAX_CALLS_PER_TURN = 4;

const TOOL = {
  type: "function",
  function: {
    name: "propose_intent",
    description:
      "Propose exactly one typed action for the parent's turn. Never decide whether money may move; " +
      "a separate policy engine does that. Use only payee ids that appear in the saved payees list.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ACTIONS },
        payeeQuery: { type: "string", description: "The words the parent used for the payee." },
        payeeId: { type: "string", description: "A saved payee id, only from the list provided." },
        amountSen: { type: "integer", description: "Amount in sen (RM300 = 30000)." },
        category: { type: "string" },
        merchant: { type: "string" },
        period: { type: "string", enum: ["week", "month"] },
        billId: { type: "string" },
        anomalies: { type: "boolean", description: "True when the parent asks which bill looks unusual." },
      },
      required: ["action"],
    },
  },
} as const;

const SYSTEM = [
  "You turn an elderly parent's plain words into one typed financial action for a Malaysian agent.",
  "You never decide whether money moves: a deterministic policy engine does that.",
  "Never invent an amount, a payee id or a bill id. If the turn is ambiguous, still propose the most",
  "literal action and leave the unclear field empty.",
].join(" ");

interface DeepSeekMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

function contextMessage(input: LlmInput): string {
  return [
    `Saved payees: ${JSON.stringify(input.payees.map((p) => ({ id: p.id, name: p.displayName, nickname: p.nickname, kind: p.kind })))}`,
    `Bills: ${JSON.stringify(input.bills.map((b) => ({ id: b.id, biller: b.biller, amountSen: b.amountSen, paid: b.paid })))}`,
    `Budgets: ${JSON.stringify(input.budgets)}`,
    `Parent turn: ${input.text}`,
  ].join("\n");
}

export function deepseekDriver(env: Env = process.env): LlmDriver {
  const baseUrl = (env.DEEPSEEK_BASE_URL || "https://api.deepseek.com/v1").replace(/\/+$/, "");
  const apiKey = env.DEEPSEEK_API_KEY ?? "";
  const model = env.DEEPSEEK_MODEL || "deepseek-chat";

  const driver: LlmDriver = {
    name: "deepseek",
    calls: 0,
    async propose(input: LlmInput): Promise<Proposal[]> {
      const messages: DeepSeekMessage[] = [
        { role: "system", content: SYSTEM },
        ...input.history.slice(-6).map((m) => ({
          role: m.role === "parent" ? ("user" as const) : ("assistant" as const),
          content: m.text,
        })),
        { role: "user", content: contextMessage(input) },
      ];

      for (let round = 0; round < MAX_CALLS_PER_TURN; round += 1) {
        driver.calls += 1;
        const response = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ model, messages, tools: [TOOL], tool_choice: "auto", temperature: 0 }),
        });
        if (!response.ok) throw new Error(`deepseek ${response.status}: ${await response.text()}`);

        const body = (await response.json()) as {
          choices?: { message?: DeepSeekMessage }[];
        };
        const reply = body.choices?.[0]?.message;
        if (!reply) return [];

        const call = reply.tool_calls?.find((c) => c.function.name === TOOL.function.name);
        if (!call) return [];
        // The model's arguments are untrusted input: parse, never trust.
        const parsed = proposalSchema.safeParse(JSON.parse(call.function.arguments || "{}"));
        return parsed.success ? [parsed.data] : [];
      }
      return [];
    },
  };

  return driver;
}

/**
 * Mock when asked, mock when there is no key, mock inside a test run — a test that reaches the
 * network is a bug, so the test environment is checked here rather than trusted to every caller.
 */
export function chooseDriver(env: Env = process.env): LlmDriver {
  const mode = (env.APP_LLM ?? "").toLowerCase();
  if (mode === "mock" || env.NODE_ENV === "test" || env.VITEST) return mockDriver();
  if (!env.DEEPSEEK_API_KEY) return mockDriver();
  return deepseekDriver(env);
}
