import { describe, expect, it } from "vitest";
import { formatMoney } from "./money";

describe("formatMoney", () => {
  it.each([
    [0, "£0.00"],
    [5, "£0.05"],
    [12450, "£124.50"],
    [129999, "£1,299.99"],
    [123456789, "£1,234,567.89"],
  ])("formats %i pence as %s", (amountMinor, expected) => {
    expect(formatMoney({ amountMinor, currency: "GBP" })).toBe(expected);
  });

  it.each([12.5, -1, Number.NaN, 2 ** 53])("rejects %s as an amount of pence", (amountMinor) => {
    expect(() => formatMoney({ amountMinor, currency: "GBP" })).toThrow(RangeError);
  });
});
