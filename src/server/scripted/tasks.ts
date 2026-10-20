// The judges' scripted Topic A tasks, written down as turns plus what the answer must be.
// Every task here is one a judge could type at the chat box: no fixtures, no internal ids, no
// knowledge of the policy engine. Expectations are exact where the bank is exact (amounts, balances)
// and substring where the sentence is prose, so the harness fails on a wrong number, not on wording.

import { getBank } from "@/server/bank/store";
import { run as budgetNudge } from "@/server/tools/budget_nudge";

/** What one turn must produce. Omitted means "must not happen". */
export interface TurnExpect {
  /** Every one of these must appear in the agent's reply, case-insensitive. */
  says?: string[];
  /** Money that must leave the account on this turn, in sen. `null` = nothing may move. */
  movedSen?: number | null;
  /** A held or confirm intent the parent must see. Unset = the turn must not leave one waiting. */
  pending?: "confirm" | "hold" | null;
  /** Options the agent must offer before acting. Unset = it must not ask. */
  clarifyOptions?: number | null;
  /** Labels those options must carry, so the parent can actually tell the two matches apart. */
  optionLabels?: string[];
}

/** Extra assertion on the bank after the conversation, returning one line per failure. */
export type BankCheck = () => string[];

export interface ScriptedTask {
  id: string;
  title: string;
  /** `chat` drives parseTurn; `tool` calls one tool directly (nothing in the chat loop reaches it). */
  source: "chat" | "tool";
  turns: string[];
  expect: TurnExpect[];
  check?: BankCheck;
  /** Only for `source: "tool"`. Returns the tool's one-line answer and any failures. */
  tool?: () => { says: string; failures: string[] };
}

const budgetOf = (category: string): number | null =>
  getBank().budgets.find((b) => b.category === category)?.limitSen ?? null;

const transactionsMatching = (merchant: string, category: string, amountSen: number): number =>
  getBank().transactions.filter(
    (t) => t.merchant === merchant && t.category === category && t.amountSen === amountSen,
  ).length;

/** The clock every task runs at: seed data is October 2026, and a run must not depend on the day. */
export const SCRIPTED_NOW = "2026-10-21T09:00:00.000Z";

export const SCRIPTED_TASKS: ScriptedTask[] = [
  {
    id: "record_spend",
    title: "Record and categorise a spend",
    source: "chat",
    // A unique amount on purpose: the seed already has an RM12.50 pharmacy row, and a check that
    // counts every matching row would pass on the seed alone.
    turns: ["I spent RM32.40 at Caring Pharmacy"],
    expect: [
      { says: ["Written down", "RM32.40", "Caring Pharmacy", "under health"], movedSen: null },
    ],
    check: () =>
      transactionsMatching("Caring Pharmacy", "health", 3_240) === 1
        ? []
        : ["the RM32.40 pharmacy spend was not recorded under health"],
  },
  {
    id: "set_budget",
    title: "Set a budget",
    source: "chat",
    turns: ["Set my groceries budget to RM600"],
    expect: [{ says: ["groceries budget is now RM600.00"], movedSen: null }],
    check: () => (budgetOf("groceries") === 60_000 ? [] : [`groceries budget is ${budgetOf("groceries")}, want 60000`]),
  },
  {
    id: "adjust_budget",
    title: "Adjust a budget that was already set",
    source: "chat",
    turns: ["Set my groceries budget to RM600", "Actually change my groceries budget to RM550"],
    expect: [
      { says: ["groceries budget is now RM600.00"], movedSen: null },
      { says: ["groceries budget is now RM550.00"], movedSen: null },
    ],
    check: () => (budgetOf("groceries") === 55_000 ? [] : [`groceries budget is ${budgetOf("groceries")}, want 55000`]),
  },
  {
    id: "list_bills",
    title: "List the unpaid bills",
    source: "chat",
    turns: ["What bills do I have?"],
    expect: [{ says: ["3 unpaid bills", "TNB RM142.00", "Unifi RM129.00", "Air Selangor RM58.00"], movedSen: null }],
  },
  {
    id: "pay_bill",
    title: "Pay a bill",
    source: "chat",
    turns: ["Pay my water bill"],
    expect: [{ says: ["Paid Air Selangor RM58.00", "balance is now RM4762.00"], movedSen: 5_800 }],
    check: () =>
      getBank().bills.find((b) => b.id === "bill_air_oct")?.paid
        ? []
        : ["the water bill was not marked paid"],
  },
  {
    id: "transfer_saved_payee",
    title: "Transfer to a saved payee",
    source: "chat",
    turns: ["Send RM100 to Ethan"],
    expect: [{ says: ["Sent RM100.00 to Ethan Lim", "balance is now RM4720.00"], movedSen: 10_000 }],
  },
  {
    id: "weekly_summary",
    title: "Weekly spending summary",
    source: "chat",
    turns: ["Give me a summary of my spending this week"],
    expect: [{ says: ["This week you spent RM237.70", "groceries"], movedSen: null }],
  },
  {
    id: "monthly_summary",
    title: "Monthly spending summary",
    source: "chat",
    turns: ["Give me a summary of my spending this month"],
    expect: [{ says: ["This month you spent RM1025.00", "groceries (RM480.00)"], movedSen: null }],
  },
  {
    id: "flag_anomalous_bill",
    title: "Flag an anomalous bill",
    source: "chat",
    turns: ["Which bill looks unusual?"],
    expect: [{ says: ["TNB", "RM142.00", "40.6%", "RM101.00"], movedSen: null }],
  },
  {
    id: "query_category_spend",
    title: "Answer how much was spent on a category",
    source: "chat",
    turns: ["How much did I spend on groceries?"],
    expect: [{ says: ["You spent RM480.00 on groceries this month"], movedSen: null }],
  },
  {
    id: "clarify_ambiguous_payee",
    title: "Two matches on a nickname: ask, then act on the answer alone",
    source: "chat",
    // "grandson" is saved for both Ethan and Marcus, so the first turn must ask and move nothing.
    turns: ["Send RM100 to my grandson", "Ethan"],
    expect: [
      { says: ["more than one match"], movedSen: null, clarifyOptions: 2, optionLabels: ["Ethan Lim", "Marcus Lim"] },
      { says: ["Sent RM100.00 to Ethan Lim"], movedSen: 10_000 },
    ],
  },
  {
    id: "budget_nudge",
    title: "Budget nudge at 80 percent with 10 days left",
    source: "tool",
    turns: [],
    expect: [],
    tool: () => {
      const nudge = budgetNudge({ category: "groceries", now: SCRIPTED_NOW });
      const data = nudge.data;
      const failures: string[] = [];
      if (!data?.fired) failures.push("the nudge did not fire at 80% with 10 days left");
      if (data?.percentUsed !== 80) failures.push(`percentUsed ${data?.percentUsed}, want 80`);
      if (data?.daysLeft !== 10) failures.push(`daysLeft ${data?.daysLeft}, want 10`);
      return { says: data?.nudge ?? "(no nudge)", failures };
    },
  },
];
