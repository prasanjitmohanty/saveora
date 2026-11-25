/** Supported currencies. Saveora is UK-only for now. */
export type Currency = "GBP";

/** An amount of money in integer minor units (pence for GBP). Never use floats for money. */
export type Money = {
  amountMinor: number;
  currency: Currency;
};

const MINOR_UNITS_PER_MAJOR: Record<Currency, number> = { GBP: 100 };

export function assertValidMoney(money: Money): void {
  if (!Number.isSafeInteger(money.amountMinor) || money.amountMinor < 0) {
    throw new RangeError(
      `Money amount must be a non-negative whole number of minor units, got ${money.amountMinor}.`,
    );
  }
  if (!(money.currency in MINOR_UNITS_PER_MAJOR)) {
    throw new RangeError(`Unsupported currency ${String(money.currency)}.`);
  }
}

const formatters = new Map<Currency, Intl.NumberFormat>();

/** Formats money for UK shoppers, e.g. `{ amountMinor: 129999, currency: "GBP" }` → "£1,299.99". */
export function formatMoney(money: Money): string {
  assertValidMoney(money);
  let formatter = formatters.get(money.currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat("en-GB", { style: "currency", currency: money.currency });
    formatters.set(money.currency, formatter);
  }
  return formatter.format(money.amountMinor / MINOR_UNITS_PER_MAJOR[money.currency]);
}

/**
 * Reads an amount typed in pounds (e.g. "129.99", "£1,299.50") as whole pence,
 * without floating-point arithmetic. Returns null for anything else.
 */
export function parsePounds(input: string): number | null {
  const match = /^£?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!match) return null;
  const pounds = Number(match[1]!.replaceAll(",", ""));
  const pence = Number((match[2] ?? "0").padEnd(2, "0"));
  const amount = pounds * 100 + pence;
  return Number.isSafeInteger(amount) ? amount : null;
}
