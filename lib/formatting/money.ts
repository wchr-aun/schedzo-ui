export function formatMoney(amount: number, currency: string) {
  return formatMoneyParts(amount, currency).map((part) => part.value).join("");
}

export function formatMoneyParts(amount: number, currency: string): Intl.NumberFormatPart[] {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
    }).formatToParts(amount / 100);
  } catch {
    return [{ type: "literal", value: `${amount} ${currency}` }];
  }
}

/** Parse a positive pounds amount, such as "12" or "12.50", into whole pence. */
export function parsePoundsToPence(value: string): number | null {
  const match = /^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const pence = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(pence) && pence > 0 ? pence : null;
}

/** Format whole pence as an editable pounds value, such as "12.50". */
export function formatPenceAsPounds(pence: number) {
  return `${Math.trunc(pence / 100)}.${String(Math.abs(pence % 100)).padStart(2, "0")}`;
}
