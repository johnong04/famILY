// One money formatter for the whole UI. Input is always integer sen (MYR); output splits
// the integer part (rendered bright) from the decimals (rendered dim). No floats in state.
export interface MoneyParts {
  int: string; // "RM4,820" (with leading "-" for negatives)
  dec: string; // ".00"
}

export function formatRM(sen: number): MoneyParts {
  const n = Math.round(sen);
  const abs = Math.abs(n);
  const ringgit = Math.floor(abs / 100);
  const cents = abs % 100;
  const grouped = String(ringgit).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return {
    int: `${n < 0 ? "-" : ""}RM${grouped}`,
    dec: `.${String(cents).padStart(2, "0")}`,
  };
}

/** Plain-text form, e.g. "RM142.00". For sentences and aria labels, not for display numerals. */
export function formatRMText(sen: number): string {
  const { int, dec } = formatRM(sen);
  return int + dec;
}

/**
 * Calendar days from the demo clock to a budget's period end, matching the rule the chat's nudge
 * uses (`src/server/tools/budget_nudge.ts`). Whole milliseconds between the two instants gave 9 for
 * a 09:00 demo clock and a midnight period end; the parent's screen and the chat must agree.
 */
export function daysLeftFor(periodEnd: string, asOf: string): number {
  const day = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  return Math.max(0, Math.round((day(periodEnd) - day(asOf)) / 86_400_000));
}
