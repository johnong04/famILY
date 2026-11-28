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
  // "who do I usually pay", "what do I usually spend on groceries": a read of the ledger's own habit,
  // through the same gate every read uses. It carries a category or nothing, never an amount.
  "recall",
  // Read-only follow-ons a parent asks after the first task: what is left, what did I just pay, how
  // much is coming. None of them can authorise money — they reach the gate like every other tool.
  "get_balance",
  "list_transactions",
  "forecast",
  "budget_nudge",
  // Stops an intent that is already waiting. It can only remove a payment, never make one.
  "cancel_pending",
  // Nothing in the turn said what to do. Carries no fields and can authorise nothing; it exists so
  // the agent can say it did not understand instead of silently running a different task.
  "unknown",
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
  /** The window list_transactions reads, e.g. "last month" is last_month. */
  window: z.enum(["week", "month", "last_month", "all"]).nullish(),
  /** How many rows a transaction question asked for: "my last five" is 5. */
  limit: z.number().int().positive().max(50).nullish(),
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

/**
 * Lowercase, punctuation to spaces, dates blanked. The parent types "RM300?", "rm300." and
 * "300 ringgit" for the same thing, and a date must never be read as an amount. Decimals keep
 * their dot; nothing else survives.
 */
export function norm(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}/g, " ")
    .replace(/[^a-z0-9.,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Ways a parent writes money, most explicit first. The last one is the loose case — "send ethan
 * 100", "budget groceries 550" — and it needs two digits so "in 2 days" is not an amount.
 */
const MONEY: RegExp[] = [
  new RegExp(String.raw`\b(?:rm|myr)\s*(${NUMBER})`),
  new RegExp(String.raw`\b(?:ringgit|duit)\s*(${NUMBER})`),
  new RegExp(String.raw`(${NUMBER})\s*(?:rm|myr|ringgit)`),
  new RegExp(
    String.raw`\b(?:send|snd|pay|bayar|transfer|trf|hantar|masukkan|give|spend|spent|spnt|beli|belanja|bought|cost|budget|bajet)\b[^.]{0,25}?\b(\d{2,}[\d,]*(?:\.\d{1,2})?)`,
  ),
];

/** The first money figure in the turn, in sen. Integer arithmetic only, never a float amount. */
export function parseAmountSen(text: string): number | null {
  const t = norm(text);
  for (const re of MONEY) {
    const m = re.exec(t);
    if (!m) continue;
    const value = Number(m[1].replace(/,/g, ""));
    if (Number.isFinite(value) && value > 0) return Math.round(value * 100);
  }
  return null;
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

/** The words a parent uses for a relation, in English or BM. "cucu" resolves to the saved "grandson". */
const RELATION_SYNONYMS: Record<string, string[]> = {
  grandson: ["cucu", "cucu lelaki"],
  daughter: ["anak", "anak perempuan"],
  electricity: ["electric", "elektrik", "letrik", "tenaga"],
  water: ["air"],
};

const synonymsOf = (relation: string | undefined): string[] => (relation ? RELATION_SYNONYMS[relation] ?? [] : []);

const CATEGORY_WORDS: Record<string, string[]> = {
  groceries: ["groceries", "grocery", "grocer", "food", "makan", "makanan", "market", "dapur", "barang dapur", "pasar", "sayur", "beras"],
  transport: ["transport", "grab", "petrol", "fuel", "toll", "parking", "minyak", "bas", "teksi", "kereta"],
  utilities: ["utilities", "electric", "electricity", "elektrik", "letrik", "tnb", "tenaga", "water", "air selangor", "unifi", "internet"],
  health: ["health", "pharmacy", "clinic", "medicine", "doctor", "ubat", "farmasi", "klinik", "doktor"],
  family: ["family", "keluarga"],
};

function categoryIn(text: string): string | null {
  for (const [category, words] of Object.entries(CATEGORY_WORDS)) {
    if (words.some((w) => mentions(text, w))) return category;
  }
  return null;
}

function periodIn(text: string): "week" | "month" | null {
  if (/\bweek\b|\bweekly\b|\bminggu\b/.test(text)) return "week";
  if (/\bmonth\b|\bmonthly\b|\bbulan\b/.test(text)) return "month";
  return null;
}

/**
 * The saved word the parent used for a payee: their relation first, then nickname, then name. A BM
 * synonym is answered with the saved relation, so "cucu" resolves through `grandson` and finds both
 * grandsons — the clarification still happens; the parser never picks one.
 */
function payeeQueryIn(text: string, payees: AgentPayee[]): string | null {
  for (const p of payees) {
    for (const word of [p.relation, p.nickname, p.displayName]) {
      if (mentions(text, word)) return word;
    }
    for (const synonym of synonymsOf(p.relation)) {
      if (mentions(text, synonym)) return p.relation;
    }
  }
  return null;
}

/**
 * Every saved person the parent's own words name — relation, nickname, full name or a BM synonym.
 * Deliberately independent of anything the model said: two grandsons are two grandsons whether or
 * not the model noticed. Billers are left out; a bill mentioned inside a transfer turn is not the
 * person the money is for.
 */
export function namedPayees(text: string, payees: AgentPayee[]): AgentPayee[] {
  return payees.filter(
    (p) =>
      p.kind !== "biller" &&
      [p.relation, p.nickname, p.displayName, ...synonymsOf(p.relation)].some((w) => mentions(text, w)),
  );
}

/** A name the parent typed after "to", e.g. "to Ahmad Rahman" — used when nothing is saved yet. */
function nameAfterTo(text: string): string | null {
  const m = /\b(?:to|kepada|kat|kpd)\s+(?:my\s+|the\s+)?([A-Za-z][A-Za-z .'-]{1,40})/i.exec(text);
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

/**
 * The bill a "pay my ... bill" turn names, or null when it names none.
 *
 * Paid bills are read too: the turn named a biller, so the answer is that biller's own bill — even
 * when it is settled — never the next unpaid one. Falling back to another biller paid Unifi or Air
 * Selangor after TNB was settled, which is money sent to an account nobody named. With no biller
 * named here, the agent asks; it does not pick.
 */
function billFor(text: string, bills: Bill[], payees: AgentPayee[]): Bill | null {
  for (const bill of bills) {
    const biller = billerFor(bill, payees);
    // The nickname matters: "bayar bil air" names the biller the way the parent saved it, not the
    // way the bill prints it.
    const words = [bill.biller, bill.category, biller?.relation, biller?.nickname, ...synonymsOf(biller?.relation)].filter(
      (w): w is string => Boolean(w),
    );
    if (words.some((w) => mentions(text, w))) return bill;
  }
  return null;
}

const PAY_VERB = /\b(pay|bayar|settle|clear|langsai)\b/;
const TRANSFER_VERB = /\b(send|snd|transfer|trf|hantar|pindah|masukkan|masuk|kirim|give|bagi|pay|bayar)\b|bank in/;
const BILL_WORD = /\b(bill|bills|bil)\b/;
const BILLER_WORD = /\b(tnb|tenaga|unifi|electric|electricity|elektrik|letrik|water|air|internet)\b/;
const SPEND_VERB = /\b(spent|spend|spnt|bought|buy|paid|beli|belanja|guna)\b/;
/** Something is wrong with a bill. Read-only, so a broad match here costs nothing but a sentence. */
const ANOMALY = /\b(anomal\w*|unusual|pelik|weird|odd|naik|high|higher|expensive|mahal|wrong)\b/;

/** Stop something that is already waiting. Checked first: it must never become a new payment. */
const CANCEL_WORD = /\b(cancel|batal|stop (it|that|the)|forget (it|that)|never ?mind|do not send|dont send|hold off)\b/;
const BALANCE_WORD = /\bbalance\b|\bbaki\b|\bhow much is left\b|\bleft in (my|the) account\b|\bin my account\b/;
const FORECAST_WORD = /\bforecast\b|\bnext week\b|\bproject\w*\b|\bestimate\b|\bhow much will i (spend|be spending)\b/;
const TRANSACTIONS_WORD = /\b(transactions?|purchases?|spending history|account history|statement|receipts?)\b/;
const USUAL_WORD = /\busual\w*\b|\btypical\w*\b|\bnormally\b|\bon average\b|\bbiasa\w*\b/;
const WHO_PAID_WORD = /\bwho (did|do|have) i (pay|paid|send|sent)\b|\bwho got paid\b/;

const COUNT_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};

/** "my last five transactions", "the latest 3 purchases", "show me 10 rows". */
function limitIn(text: string): number | null {
  const m = /\b(?:last|latest|recent|top)\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\b/.exec(text);
  if (!m) return null;
  const count = COUNT_WORDS[m[1]] ?? Number(m[1]);
  return Number.isFinite(count) && count > 0 ? count : null;
}

/**
 * The parent turn before this one. History already ends with the current turn, so the search runs
 * backwards for a parent entry that is not the text being parsed now.
 */
function previousParentTurn(input: LlmInput): string | null {
  for (let i = input.history.length - 1; i >= 0; i -= 1) {
    const entry = input.history[i];
    if (entry.role === "parent" && entry.text !== input.text) return entry.text;
  }
  return null;
}

/**
 * Deterministic keyword parser over every baseline Topic A task, written for how a parent actually
 * types: lowercase, no punctuation, BM mixed in, "tnb", "300ringgit". Order matters — a bill
 * payment is checked before a transfer, so "pay my electric bill" never becomes a transfer, and a
 * category makes a "how much" a spend query while a bare period makes it a summary.
 */
export function mockProposal(input: LlmInput): Proposal[] {
  const text = input.text;
  const t = norm(text);
  const amountSen = parseAmountSen(text);
  const category = categoryIn(t);
  const period = periodIn(t);
  const billWord = BILL_WORD.test(t);
  const payVerb = PAY_VERB.test(t);

  // Stopping a waiting payment comes before every branch that could start a new one.
  if (CANCEL_WORD.test(t)) return [{ action: "cancel_pending" }];

  // "who did I pay last month" is a roll-up of the same rows a transaction list reads.
  if (WHO_PAID_WORD.test(t)) {
    return [{ action: "list_transactions", window: /last month|bulan lepas/.test(t) ? "last_month" : "month" }];
  }

  // Asked before the "how much" branch: "how much is left" is a balance, not a spend total.
  if (BALANCE_WORD.test(t)) return [{ action: "get_balance" }];

  if (FORECAST_WORD.test(t)) return [{ action: "forecast" }];

  if (TRANSACTIONS_WORD.test(t)) {
    const window = /last month|bulan lepas/.test(t) ? "last_month" : (periodIn(t) ?? "all");
    return [{ action: "list_transactions", window, limit: limitIn(t) }];
  }

  if (payVerb && (billWord || BILLER_WORD.test(t))) {
    // No bill id means the turn named nobody: the agent asks which bill rather than picking one.
    return [{ action: "pay_bill", billId: billFor(text, input.bills, input.payees)?.id }];
  }

  // "what do I usually spend on groceries", "who do I usually pay": a question about the habit behind
  // the rows, not about a total, so it is answered from the ledger's own medians. It sits after the
  // bill branch so "my usual electric bill" is still a bill, and it never carries an amount.
  if (amountSen === null && USUAL_WORD.test(t)) return [{ action: "recall", category }];

  // "how much did I spend this week" is the weekly summary; "how much did I spend on groceries"
  // is the category query. The difference is whether the parent named a category.
  if (amountSen === null && /\bhow much\b|\bberapa\b|\btotal\b|\bwhat did i (spend|spent|belanja)\b/.test(t)) {
    return category
      ? [{ action: "query_spend", category, period: period ?? "month" }]
      : [{ action: "summarise", period: period ?? "month" }];
  }

  if (amountSen === null && /\bsummar\w*\b|\bspending\b|\bbelanja\b/.test(t)) {
    return [{ action: "summarise", period: period ?? "month" }];
  }

  if (ANOMALY.test(t) && (billWord || BILLER_WORD.test(t))) {
    return [{ action: "list_bills", anomalies: true }];
  }

  if (amountSen === null && /\bnudge\b|how am i doing|budget.{0,20}(left|used|remaining)|running out|on track/.test(t)) {
    return [{ action: "budget_nudge", category: category ?? "groceries" }];
  }

  if (amountSen !== null && (SPEND_VERB.test(t) || (/\bat\b|\bkat\b|\bdi\b/.test(t) && !TRANSFER_VERB.test(t)))) {
    // "rm32.40 at caring pharmacy" is a spend with no verb, so it counts too — but only when no
    // transfer or payment verb is in the turn, which would make the money figure something else.
    const merchant = /\b(?:at|from|kat|di)\s+([A-Za-z][A-Za-z'&. ]{1,30})/i.exec(text)?.[1]?.trim() ?? "unknown";
    return [{ action: "record_spend", amountSen, merchant, category: category ?? "groceries" }];
  }

  if (amountSen !== null && /\bbudget\b|\bbajet\b/.test(t)) {
    return [{ action: "set_budget", amountSen, category: category ?? "groceries" }];
  }

  if (billWord) return [{ action: "list_bills" }];

  if (/\b(who is|find|which|siapa)\b/.test(t)) {
    const query = payeeQueryIn(text, input.payees) ?? nameAfterTo(text);
    return query ? [{ action: "find_payee", payeeQuery: query }] : [{ action: "list_bills" }];
  }

  if (TRANSFER_VERB.test(t)) {
    const query = payeeQueryIn(text, input.payees) ?? nameAfterTo(text);
    return [{ action: "transfer", payeeQuery: query, amountSen }];
  }

  // "And on transport?" carries a category and nothing else. Its meaning is the previous question,
  // which the parent should not have to retype. Only a spend query carries over: a follow-up may
  // never become the thing that moves money.
  if (category && amountSen === null && !billWord && !TRANSFER_VERB.test(t)) {
    const previous = previousParentTurn(input);
    const carried = previous ? mockProposal({ ...input, text: previous, history: [] })[0]?.action : null;
    if (carried === "query_spend" || carried === "summarise") {
      return [{ action: "query_spend", category, period: period ?? "month" }];
    }
  }

  // Nothing in the turn says what to do with it. Answer honestly rather than running some other task.
  return [{ action: "unknown" }];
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
        window: {
          type: "string",
          enum: ["week", "month", "last_month", "all"],
          description: "For list_transactions: which period of rows to read.",
        },
        limit: { type: "integer", description: "How many transactions the parent asked for." },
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
