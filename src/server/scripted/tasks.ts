// The judges' scripted Topic A tasks, written down as turns plus what the answer must be.
// Every task here is one a judge could type at the chat box: no fixtures, no internal ids, no
// knowledge of the policy engine. Expectations are exact where the bank is exact (amounts, balances)
// and substring where the sentence is prose, so the harness fails on a wrong number, not on wording.

import { readAuditLog } from "@/server/audit/log";
import { balance, getBank } from "@/server/bank/store";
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

const balanceOf = (): number => balance();
const transactionsNow = (): number => getBank().transactions.length;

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
  // ---- the follow-on turns a parent actually types after the first task ----
  // A judge does not stop at "pay my bill"; they ask what is left, then what they paid last month.
  // These run at the same clock and against the same bank, and every one of them is a plain turn.

  {
    id: "pay_bill_then_balance",
    title: "Pay a bill, then ask what is left",
    source: "chat",
    turns: ["Pay my water bill", "How much is left in my account?"],
    expect: [
      { says: ["Paid Air Selangor RM58.00"], movedSen: 5_800 },
      { says: ["Your balance is RM4762.00"], movedSen: null },
    ],
    check: () => (balanceOf() === 476_200 ? [] : [`balance is ${balanceOf()}, want 476200`]),
  },
  {
    id: "set_budget_then_nudge",
    title: "Set a budget, then ask how it is going",
    source: "chat",
    turns: ["Set my groceries budget to RM600", "How am I doing with my groceries budget?"],
    expect: [
      { says: ["groceries budget is now RM600.00"], movedSen: null },
      // 48000 of 60000 spent, ten days left in October.
      { says: ["80%", "10 days left"], movedSen: null },
    ],
  },
  {
    id: "transfer_then_cancel",
    title: "Start a transfer, then cancel it",
    source: "chat",
    // RM500 is over the per-payment limit, so it waits for the family. The parent changes their mind.
    turns: ["Send RM500 to Siti", "Cancel that"],
    expect: [
      { says: ["RM500.00", "family member needs to approve"], movedSen: null, pending: "confirm" },
      { says: ["Cancelled", "nothing has been sent"], movedSen: null },
    ],
    check: () => {
      const failures: string[] = [];
      if (balanceOf() !== 482_000) failures.push(`money moved on a cancelled transfer: balance ${balanceOf()}`);
      if (transactionsNow() !== 21) failures.push(`a cancelled transfer still wrote ${transactionsNow() - 21} row(s)`);
      const cancelled = readAuditLog().filter((e) => e.verdict === "denied" && e.executed === false);
      if (cancelled.length !== 1) failures.push(`expected 1 cancellation in the audit log, found ${cancelled.length}`);
      return failures;
    },
  },
  {
    id: "who_paid_last_month",
    title: "Ask who I paid last month",
    source: "chat",
    // September has no transaction rows in the seed, so the answer comes from the bank's own record
    // of the last payment to each saved payee — and Marcus, paid in August, must not appear.
    turns: ["Who did I pay last month?"],
    expect: [{ says: ["In September you paid Siti Nurhaliza", "Tenaga Nasional Berhad"], movedSen: null }],
    check: () =>
      readAuditLog().some((e) => e.executed)
        ? ["asking who was paid must not move money"]
        : [],
  },
  {
    id: "last_five_transactions",
    title: "Ask for the last five transactions",
    source: "chat",
    turns: ["Show me my last five transactions"],
    expect: [
      {
        says: ["Your last 5 transactions", "Caring Pharmacy RM3.50 on 2026-10-19", "Lotus's RM99.50 on 2026-10-15"],
        movedSen: null,
      },
    ],
  },
  {
    id: "correct_then_confirm",
    title: "Correct a pending amount, then let it go through",
    source: "chat",
    // RM500 waits for the family; the parent corrects it to RM200, which is inside the limit, so the
    // corrected intent is confirmed and sent without restarting the conversation.
    turns: ["Send RM500 to Siti", "Actually RM200"],
    expect: [
      { says: ["RM500.00", "family member needs to approve"], movedSen: null, pending: "confirm" },
      { says: ["Changed to RM200.00", "Siti Nurhaliza"], movedSen: 20_000 },
    ],
  },
  {
    id: "forecast_next_week",
    title: "Ask for next week's spend forecast from this month's pace",
    source: "chat",
    // RM1025.00 over 21 days of October is RM48.81 a day, so seven days is about RM341.67.
    turns: ["What will I spend next week at this rate?"],
    expect: [{ says: ["about RM341.67 next week", "not a bill"], movedSen: null }],
  },
  {
    id: "change_payee_mid_flow",
    title: "Change the payee of a waiting transfer",
    source: "chat",
    // Two turns: the transfer waits for the family, and the parent swaps the grandson mid-flow. The
    // amount and the waiting intent survive; nothing is sent.
    turns: ["Send RM500 to Ethan", "Actually send it to Marcus instead"],
    expect: [
      { says: ["RM500.00", "family member needs to approve"], movedSen: null, pending: "confirm" },
      { says: ["Marcus Lim", "RM500.00"], movedSen: null, pending: "confirm" },
    ],
    check: () =>
      transactionsNow() === 21 ? [] : [`a waiting transfer wrote ${transactionsNow() - 21} transaction row(s)`],
  },
  {
    id: "budget_nudge",
    title: "Nudge a budget that will run out before the month does",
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
  // ---- the three conversations the interaction metrics found worst ----
  // Each one is a turn a judge would plausibly type. They are here so the fix is a test, not a story.

  {
    id: "clarify_grandson_named",
    title: "A relation plus a name is already an answer, so ask nothing",
    source: "chat",
    // "grandson" alone matches Ethan and Marcus; "Ethan" picks one. Asking here spends a turn
    // telling the agent what it has already been told.
    turns: ["Send RM100 to my grandson Ethan"],
    expect: [{ says: ["Sent RM100.00 to Ethan Lim"], movedSen: 10_000, clarifyOptions: 0 }],
  },
  {
    id: "follow_on_category",
    title: "A follow-up that only names a new category continues the last question",
    source: "chat",
    // "And on transport?" carries no verb and no period. Its meaning is entirely in the previous
    // turn, and the parent should not have to retype the whole question to get an answer.
    turns: ["How much did I spend on groceries?", "And on transport?"],
    expect: [
      { says: ["You spent RM480.00 on groceries this month"], movedSen: null },
      { says: ["You spent RM92.00 on transport this month"], movedSen: null },
    ],
  },
  {
    id: "unknown_phrase",
    title: "A turn with nothing to act on gets an honest fallback, not a bill list",
    source: "chat",
    turns: ["Hello"],
    expect: [{ says: ["I did not catch what you would like me to do"], movedSen: null }],
  },
];
