// The tool surface, in one place, for the agent loop to hand to the model as a menu.

import * as budgetNudge from "./budget_nudge";
import * as cancelPending from "./cancel_pending";
import * as findPayee from "./find_payee";
import * as flagAnomalies from "./flag_anomalies";
import * as forecastSpend from "./forecast_spend";
import * as getBalance from "./get_balance";
import * as listBills from "./list_bills";
import * as listTransactions from "./list_transactions";
import * as memory from "./memory";
import * as payBill from "./pay_bill";
import * as querySpend from "./query_spend";
import * as recordSpend from "./record_spend";
import * as setBudget from "./set_budget";
import * as summariseSpend from "./summarise_spend";
import * as transfer from "./transfer";

export {
  budgetNudge,
  cancelPending,
  findPayee,
  flagAnomalies,
  forecastSpend,
  getBalance,
  listBills,
  listTransactions,
  memory,
  payBill,
  querySpend,
  recordSpend,
  setBudget,
  summariseSpend,
  transfer,
};

/** Baseline Topic A surface, keyed by the name the model calls. */
export const TOOLS = {
  record_spend: recordSpend,
  set_budget: setBudget,
  list_bills: listBills,
  pay_bill: payBill,
  transfer,
  find_payee: findPayee,
  query_spend: querySpend,
  summarise_spend: summariseSpend,
  flag_anomalies: flagAnomalies,
  budget_nudge: budgetNudge,
  cancel_pending: cancelPending,
  list_transactions: listTransactions,
  get_balance: getBalance,
  memory,
  forecast_spend: forecastSpend,
} as const;

export type ToolName = keyof typeof TOOLS;
