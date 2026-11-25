import { describe, expect, it } from "vitest";
import { merchantReliability, rankDeals, recommendedScore, RELEVANCE_TIERS, type RankableDeal } from "./ranking";

const DAY = 86_400_000;
const NOW = new Date("2026-11-25T12:00:00Z");
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);

function deal(id: string, overrides: Partial<RankableDeal> = {}): RankableDeal {
  return {
    id,
    savingPercent: 20,
    savingAmountMinor: 2000,
    dealSince: ago(1),
    merchantReliability: 0.5,
    relevance: null,
    ...overrides,
  };
}

const ids = (deals: RankableDeal[]) => deals.map((entry) => entry.id);

describe("merchantReliability", () => {
  it("is the share of a retailer's checked offers that are published and verified, smoothed towards one half", () => {
    expect(merchantReliability({ checkedOffers: 0, reliableOffers: 0 })).toBe(0.5);
    expect(merchantReliability({ checkedOffers: 10, reliableOffers: 10 })).toBeCloseTo(11 / 12);
    expect(merchantReliability({ checkedOffers: 10, reliableOffers: 0 })).toBeCloseTo(1 / 12);
  });

  it("trusts a long record more than a short one with the same share", () => {
    expect(merchantReliability({ checkedOffers: 100, reliableOffers: 100 })).toBeGreaterThan(
      merchantReliability({ checkedOffers: 2, reliableOffers: 2 }),
    );
  });
});

describe("recommendedScore", () => {
  it("weighs verified saving, freshness and merchant reliability", () => {
    const best = recommendedScore(deal("a", { savingPercent: 50, dealSince: NOW, merchantReliability: 1 }), NOW);
    const worst = recommendedScore(deal("b", { savingPercent: 0, dealSince: ago(30), merchantReliability: 0 }), NOW);
    expect(best).toBeCloseTo(1);
    expect(worst).toBeCloseTo(0);
  });

  it("gives no extra credit for savings above 50%", () => {
    expect(recommendedScore(deal("a", { savingPercent: 80 }), NOW)).toBe(
      recommendedScore(deal("b", { savingPercent: 50 }), NOW),
    );
  });

  it("treats a Deal as less fresh the longer its price has applied, down to nothing after 14 days", () => {
    const score = (days: number) => recommendedScore(deal("a", { dealSince: ago(days) }), NOW);
    expect(score(0)).toBeGreaterThan(score(7));
    expect(score(7)).toBeGreaterThan(score(14));
    expect(score(14)).toBe(score(30));
  });
});

describe("rankDeals", () => {
  it("recommends by combined score, most recommended first", () => {
    const deals = [
      deal("small-old-saving", { savingPercent: 10, dealSince: ago(13) }),
      deal("big-new-saving", { savingPercent: 40, dealSince: ago(0) }),
      deal("big-saving-unreliable-merchant", { savingPercent: 40, dealSince: ago(0), merchantReliability: 0.1 }),
    ];
    expect(ids(rankDeals(deals, "recommended", NOW))).toEqual([
      "big-new-saving",
      "big-saving-unreliable-merchant",
      "small-old-saving",
    ]);
  });

  it("ranks exact identifier matches first, then exact names, then text matches, regardless of saving", () => {
    const deals = [
      deal("text", { savingPercent: 60, relevance: { tier: RELEVANCE_TIERS.text, score: 0.9 } }),
      deal("partial", { savingPercent: 60, relevance: { tier: RELEVANCE_TIERS.partial, score: 1 } }),
      deal("identifier", { savingPercent: 10, relevance: { tier: RELEVANCE_TIERS.identifier, score: 0.1 } }),
      deal("name", { savingPercent: 10, relevance: { tier: RELEVANCE_TIERS.exactName, score: 0.1 } }),
    ];
    expect(ids(rankDeals(deals, "relevance", NOW))).toEqual(["identifier", "name", "text", "partial"]);
  });

  it("orders equally relevant matches by text score, then by recommendation", () => {
    const deals = [
      deal("weaker-match", { savingPercent: 60, relevance: { tier: RELEVANCE_TIERS.text, score: 0.2 } }),
      deal("stronger-small", { savingPercent: 10, relevance: { tier: RELEVANCE_TIERS.text, score: 0.8 } }),
      deal("stronger-big", { savingPercent: 40, relevance: { tier: RELEVANCE_TIERS.text, score: 0.8 } }),
    ];
    expect(ids(rankDeals(deals, "relevance", NOW))).toEqual(["stronger-big", "stronger-small", "weaker-match"]);
  });

  it("sorts newest Deals first by when their current price started", () => {
    const deals = [deal("older", { dealSince: ago(5) }), deal("unknown", { dealSince: null }), deal("newer", { dealSince: ago(1) })];
    expect(ids(rankDeals(deals, "newest", NOW))).toEqual(["newer", "older", "unknown"]);
  });

  it("sorts by verified saving percentage, then by amount", () => {
    const deals = [
      deal("small", { savingPercent: 15, savingAmountMinor: 9000 }),
      deal("big-cheap", { savingPercent: 30, savingAmountMinor: 500 }),
      deal("big-dear", { savingPercent: 30, savingAmountMinor: 5000 }),
    ];
    expect(ids(rankDeals(deals, "saving", NOW))).toEqual(["big-dear", "big-cheap", "small"]);
  });

  it("breaks complete ties by id so pages are stable", () => {
    expect(ids(rankDeals([deal("b"), deal("a"), deal("c")], "saving", NOW))).toEqual(["a", "b", "c"]);
  });
});
