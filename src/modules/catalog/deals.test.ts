import { describe, expect, it } from "vitest";
import { assessOfferPricing, type DealRule, type PriceObservationSpan } from "./deals";

const DAY = 86_400_000;
const NOW = new Date("2026-11-25T12:00:00Z");
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);
const gbp = (amountMinor: number) => ({ amountMinor, currency: "GBP" as const });
const span = (pence: number, fromDaysAgo: number, toDaysAgo: number): PriceObservationSpan => ({
  price: gbp(pence),
  firstObservedAt: ago(fromDaysAgo),
  lastObservedAt: ago(toDaysAgo),
});

/** 20% and £10.00 minimums; a price counts once held for 14 of the last 90 days. */
const rule: DealRule = { minSavingPercent: 20, minSavingPence: 1000, lookbackDays: 90, minEstablishedDays: 14 };

describe("assessOfferPricing", () => {
  it("qualifies a Deal against an earlier price the platform observed for long enough", () => {
    const pricing = assessOfferPricing({
      currentPrice: gbp(8000),
      observations: [span(10000, 30, 10), span(8000, 9, 0)],
      comparisonPrice: null,
      rule,
      now: NOW,
    });

    expect(pricing).toEqual({
      freshness: "fresh",
      lastVerifiedAt: NOW,
      currentPriceSince: ago(9),
      isDeal: true,
      verifiedSaving: {
        currentPrice: gbp(8000),
        comparisonPrice: gbp(10000),
        amount: gbp(2000),
        percent: 20,
        evidence: { kind: "price_history", price: gbp(10000), from: ago(30), to: ago(10) },
      },
    });
  });

  it("qualifies a Deal against an Editor's comparison price with its source and observation time", () => {
    const pricing = assessOfferPricing({
      currentPrice: gbp(8000),
      observations: [span(8000, 0, 0)],
      comparisonPrice: { price: gbp(10000), source: "Retailer price history page", observedAt: ago(3), origin: "editor" },
      rule,
      now: NOW,
    });

    expect(pricing.isDeal).toBe(true);
    expect(pricing.verifiedSaving).toEqual({
      currentPrice: gbp(8000),
      comparisonPrice: gbp(10000),
      amount: gbp(2000),
      percent: 20,
      evidence: { kind: "editor", price: gbp(10000), source: "Retailer price history page", observedAt: ago(3) },
    });
  });

  describe("thresholds: both the percent and the absolute minimum must be met", () => {
    const withComparison = (current: number, comparison: number, dealRule: DealRule | null = rule) =>
      assessOfferPricing({
        currentPrice: gbp(current),
        observations: [span(comparison, 40, 10), span(current, 9, 0)],
        comparisonPrice: null,
        rule: dealRule,
        now: NOW,
      });

    it("is a Deal at exactly the percent minimum", () => {
      // £100.00 → £80.00 saves exactly 20% and £20.00.
      expect(withComparison(8000, 10000).isDeal).toBe(true);
    });

    it("is not a Deal just below the percent minimum", () => {
      // £100.00 → £80.01 saves £19.99, 19.99%.
      const pricing = withComparison(8001, 10000);
      expect(pricing.isDeal).toBe(false);
      expect(pricing.verifiedSaving?.amount).toEqual(gbp(1999));
      expect(pricing.verifiedSaving?.percent).toBe(19);
    });

    it("is a Deal at exactly the absolute minimum", () => {
      // £50.00 → £40.00 saves exactly £10.00 (20%).
      expect(withComparison(4000, 5000).isDeal).toBe(true);
    });

    it("is not a Deal just below the absolute minimum, even with a large percent saving", () => {
      // £30.00 → £20.01 saves £9.99 (33%).
      const pricing = withComparison(2001, 3000);
      expect(pricing.isDeal).toBe(false);
      expect(pricing.verifiedSaving?.percent).toBe(33);
    });

    it("is never a Deal in a category without a configured Deal Rule", () => {
      const pricing = withComparison(5000, 10000, null);
      expect(pricing).toMatchObject({ freshness: "fresh", isDeal: false, verifiedSaving: null });
    });
  });

  describe("comparison evidence", () => {
    it("makes no savings claim without any comparison evidence", () => {
      const pricing = assessOfferPricing({
        currentPrice: gbp(8000),
        observations: [span(8000, 30, 0)],
        comparisonPrice: null,
        rule,
        now: NOW,
      });
      expect(pricing).toEqual({
        freshness: "fresh",
        lastVerifiedAt: NOW,
        currentPriceSince: ago(30),
        verifiedSaving: null,
        isDeal: false,
      });
    });

    it("never treats a feed-supplied was price (RRP) as evidence", () => {
      const pricing = assessOfferPricing({
        currentPrice: gbp(8000),
        observations: [span(8000, 0, 0)],
        comparisonPrice: { price: gbp(12000), source: "Pilot feed was price", observedAt: NOW, origin: "feed" },
        rule,
        now: NOW,
      });
      expect(pricing).toMatchObject({ verifiedSaving: null, isDeal: false });
    });

    it("needs the earlier price to have been observed for the minimum number of days", () => {
      const assess = (fromDaysAgo: number) =>
        assessOfferPricing({
          currentPrice: gbp(8000),
          observations: [span(10000, fromDaysAgo, 10), span(8000, 9, 0)],
          comparisonPrice: null,
          rule,
          now: NOW,
        });
      expect(assess(24).isDeal).toBe(true);
      expect(assess(23.99).verifiedSaving).toBeNull();
    });

    it("only counts the part of an earlier price inside the lookback window", () => {
      const pricing = assessOfferPricing({
        currentPrice: gbp(8000),
        observations: [span(10000, 200, 80), span(8000, 79, 0)],
        comparisonPrice: null,
        rule,
        now: NOW,
      });
      // 90 to 80 days ago is only 10 days of evidence.
      expect(pricing.verifiedSaving).toBeNull();
    });

    it("stops claiming a saving once the current price has held for the whole lookback window", () => {
      const pricing = assessOfferPricing({
        currentPrice: gbp(8000),
        observations: [span(10000, 200, 91), span(8000, 91, 0)],
        comparisonPrice: null,
        rule,
        now: NOW,
      });
      expect(pricing.verifiedSaving).toBeNull();
    });

    it("compares with the lowest earlier price, not a higher one raised just before the reduction", () => {
      const pricing = assessOfferPricing({
        currentPrice: gbp(8000),
        observations: [span(10000, 60, 40), span(15000, 39, 20), span(8000, 19, 0)],
        comparisonPrice: null,
        rule,
        now: NOW,
      });
      expect(pricing.verifiedSaving).toMatchObject({ comparisonPrice: gbp(10000), amount: gbp(2000) });
    });

    it("compares with a lower earlier price even if it was short-lived, once some earlier price was established", () => {
      const pricing = assessOfferPricing({
        currentPrice: gbp(8000),
        observations: [span(10000, 60, 20), span(9000, 19, 15), span(8000, 14, 0)],
        comparisonPrice: null,
        rule,
        now: NOW,
      });
      expect(pricing.verifiedSaving).toMatchObject({
        comparisonPrice: gbp(9000),
        amount: gbp(1000),
        percent: 11,
        evidence: { kind: "price_history", from: ago(19), to: ago(15) },
      });
      expect(pricing.isDeal).toBe(false);
    });

    it("makes no claim when no earlier price was held long enough, such as a brief spike", () => {
      const pricing = assessOfferPricing({
        currentPrice: gbp(8000),
        observations: [span(15000, 12, 10), span(8000, 9, 0)],
        comparisonPrice: null,
        rule,
        now: NOW,
      });
      expect(pricing.verifiedSaving).toBeNull();
    });

    it("rejects an Editor's comparison price above a lower price the platform observed earlier", () => {
      const pricing = assessOfferPricing({
        currentPrice: gbp(8000),
        observations: [span(9000, 5, 2), span(8000, 1, 0)],
        comparisonPrice: { price: gbp(12000), source: "Retailer price history page", observedAt: ago(6), origin: "editor" },
        rule,
        now: NOW,
      });
      expect(pricing.verifiedSaving).toBeNull();
    });

    it("rejects an Editor's comparison price observed before the lookback window", () => {
      const pricing = assessOfferPricing({
        currentPrice: gbp(8000),
        observations: [span(8000, 0, 0)],
        comparisonPrice: { price: gbp(12000), source: "Retailer price history page", observedAt: ago(91), origin: "editor" },
        rule,
        now: NOW,
      });
      expect(pricing.verifiedSaving).toBeNull();
    });

    it("uses the lower comparison price when both kinds of evidence qualify", () => {
      const pricing = assessOfferPricing({
        currentPrice: gbp(8000),
        observations: [span(11000, 40, 10), span(8000, 9, 0)],
        comparisonPrice: { price: gbp(10500), source: "Retailer price history page", observedAt: ago(5), origin: "editor" },
        rule,
        now: NOW,
      });
      expect(pricing.verifiedSaving?.evidence).toMatchObject({ kind: "editor", price: gbp(10500) });
    });
  });

  describe("price changes", () => {
    it("makes no claim for a current price that hasn't been observed", () => {
      const pricing = assessOfferPricing({
        currentPrice: gbp(7000),
        observations: [span(10000, 40, 10), span(8000, 9, 0)],
        comparisonPrice: null,
        rule,
        now: NOW,
      });
      expect(pricing).toEqual({
        freshness: "stale",
        lastVerifiedAt: null,
        currentPriceSince: null,
        verifiedSaving: null,
        isDeal: false,
      });
    });

    it("recomputes the claim against the newly observed price", () => {
      const pricing = assessOfferPricing({
        currentPrice: gbp(7000),
        observations: [span(10000, 40, 10), span(8000, 9, 1), span(7000, 0.5, 0)],
        comparisonPrice: null,
        rule,
        now: NOW,
      });
      expect(pricing.verifiedSaving).toMatchObject({ comparisonPrice: gbp(8000), amount: gbp(1000), percent: 12 });
      expect(pricing.isDeal).toBe(false);
    });

    it("ends the claim when the price rises above a lower price observed earlier in the window", () => {
      const pricing = assessOfferPricing({
        currentPrice: gbp(9500),
        observations: [span(10000, 40, 10), span(8000, 9, 1), span(9500, 0.5, 0)],
        comparisonPrice: null,
        rule,
        now: NOW,
      });
      expect(pricing).toMatchObject({ freshness: "fresh", verifiedSaving: null, isDeal: false });
    });
  });

  describe("current price start", () => {
    it("dates the current price from the first observation of its latest run, across gaps at that price", () => {
      const pricing = assessOfferPricing({
        currentPrice: gbp(8000),
        observations: [span(8000, 40, 31), span(10000, 30, 10), span(8000, 9, 5), span(8000, 3, 0)],
        comparisonPrice: null,
        rule,
        now: NOW,
      });
      expect(pricing.currentPriceSince).toEqual(ago(9));
    });
  });

  describe("freshness", () => {
    const observedHoursAgo = (hours: number) =>
      assessOfferPricing({
        currentPrice: gbp(8000),
        observations: [
          span(10000, 40, 10),
          { price: gbp(8000), firstObservedAt: ago(9), lastObservedAt: new Date(NOW.getTime() - hours * 3_600_000) },
        ],
        comparisonPrice: null,
        rule,
        now: NOW,
      });

    it("supports a claim with evidence exactly 24 hours old", () => {
      expect(observedHoursAgo(24)).toMatchObject({ freshness: "fresh", isDeal: true });
    });

    it("marks the offer stale and makes no claim once evidence is older than 24 hours", () => {
      const pricing = observedHoursAgo(24 + 1 / 3600);
      expect(pricing).toMatchObject({ freshness: "stale", verifiedSaving: null, isDeal: false });
      expect(pricing.lastVerifiedAt).toEqual(new Date(NOW.getTime() - 24 * 3_600_000 - 1000));
    });

    it("marks an offer that has never been observed stale", () => {
      const pricing = assessOfferPricing({ currentPrice: gbp(8000), observations: [], comparisonPrice: null, rule, now: NOW });
      expect(pricing).toEqual({ freshness: "stale", lastVerifiedAt: null, currentPriceSince: null, verifiedSaving: null, isDeal: false });
    });
  });
});
