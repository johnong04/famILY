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
