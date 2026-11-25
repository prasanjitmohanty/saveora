import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { dealRuleFor, parseDealRules } from "./deal-rules";

const technology = { minSavingPercent: 10, minSavingPence: 1000, lookbackDays: 90, minEstablishedDays: 14 };
const tvs = { minSavingPercent: 8, minSavingPence: 5000, lookbackDays: 90, minEstablishedDays: 14 };
const calibration = { approvedBy: "Platform owner", approvedOn: "2026-12-01", basis: "Pilot feed sample, Nov 2026" };

function config(status: "approved" | "provisional", rules: Record<string, unknown>) {
  return JSON.stringify({ format: "saveora-deal-rules/v1", status, rules });
}

describe("dealRuleFor", () => {
  const rules = parseDealRules(config("provisional", { technology, tvs }));

  it("uses a category's own Deal Rule", () => {
    expect(dealRuleFor(rules, { slug: "tvs", parentSlug: "technology" })).toEqual(tvs);
  });

  it("lets a subcategory inherit its parent's Deal Rule", () => {
    expect(dealRuleFor(rules, { slug: "phones", parentSlug: "technology" })).toEqual(technology);
  });

  it("has no Deal Rule for an unconfigured category or a Product without one", () => {
    expect(dealRuleFor(rules, { slug: "clothing", parentSlug: "fashion" })).toBeNull();
    expect(dealRuleFor(rules, null)).toBeNull();
  });
});

describe("parseDealRules", () => {
  it("requires each approved Deal Rule to record its calibration with the platform owner", () => {
    expect(() => parseDealRules(config("approved", { technology }))).toThrow(/calibration/);
    expect(parseDealRules(config("approved", { technology: { ...technology, calibration } }))).toMatchObject({
      status: "approved",
      rules: { technology },
    });
  });

  it.each([
    ["a fractional percent", { ...technology, minSavingPercent: 12.5 }],
    ["a percent of 100", { ...technology, minSavingPercent: 100 }],
    ["no absolute minimum", { ...technology, minSavingPence: 0 }],
    ["an established period longer than the lookback", { ...technology, minEstablishedDays: 91 }],
  ])("rejects %s", (_label, rule) => {
    expect(() => parseDealRules(config("provisional", { technology: rule }))).toThrow();
  });

  it("rejects an unknown format or status", () => {
    expect(() => parseDealRules(JSON.stringify({ format: "other", status: "approved", rules: {} }))).toThrow();
    expect(() => parseDealRules(JSON.stringify({ format: "saveora-deal-rules/v1", status: "draft", rules: {} }))).toThrow();
  });
});

describe("committed Deal Rules files", () => {
  it("are valid, and only the provisional file is marked provisional", async () => {
    const approved = parseDealRules(await readFile("config/deal-rules.json", "utf8"));
    const provisional = parseDealRules(await readFile("config/deal-rules.provisional.json", "utf8"));
    expect(approved.status).toBe("approved");
    expect(provisional.status).toBe("provisional");
  });
});
