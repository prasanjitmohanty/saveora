import { describe, expect, it } from "vitest";
import { formatMoney, parsePounds } from "./money";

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

describe("parsePounds", () => {
  it.each([
    ["129.99", 12999],
    ["£1,299.50", 129950],
    [" 84 ", 8400],
    ["0.5", 50],
    ["7.05", 705],
  ])("reads %j as %i pence", (input, expected) => {
    expect(parsePounds(input)).toBe(expected);
  });

  it.each(["", "abc", "12.345", "-3", "1,2,3.4", "12.", "1e3"])("rejects %j", (input) => {
    expect(parsePounds(input)).toBeNull();
  });
});
