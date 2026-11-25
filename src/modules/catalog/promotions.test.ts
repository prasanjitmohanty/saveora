import { describe, expect, it } from "vitest";
import type { OfferPricing } from "./deals";
import { assessCoupon, assessOfferPromotions, type CouponTerms } from "./promotions";

const NOW = new Date("2026-11-25T12:00:00Z");
const HOUR = 3_600_000;
const gbp = (amountMinor: number) => ({ amountMinor, currency: "GBP" as const });

const coupon = (overrides: Partial<CouponTerms> = {}): CouponTerms => ({
  code: "TRAIL10",
  reduction: { kind: "percent", percent: 10 },
  minimumSpendMinor: null,
  eligibility: { audience: "everyone" },
  stackable: "not_stated",
  terms: null,
  expiresOn: null,
  source: "Retailer offers page",
  ...overrides,
});

const assess = (terms: CouponTerms | null, overrides: Partial<Parameters<typeof assessCoupon>[0]> = {}) =>
  assessCoupon({
    coupon: terms,
    checkedAt: new Date(NOW.getTime() - HOUR),
    price: gbp(8000),
    priceFresh: true,
    priceAlreadyReduced: false,
    now: NOW,
    ...overrides,
  });

describe("assessCoupon", () => {
  it("counts an evidenced code every shopper can use as a saving on the current price", () => {
    expect(assess(coupon({ minimumSpendMinor: 5000 }))).toMatchObject({
      saving: { amount: gbp(800), priceWithCode: gbp(7200) },
      notCounted: [],
    });
  });

  it("never counts a code restricted to some shoppers, or one whose eligibility isn't stated", () => {
    expect(assess(coupon({ eligibility: { audience: "restricted", restriction: "App only" } }))).toMatchObject({
      saving: null,
      notCounted: ["restricted"],
    });
    expect(assess(coupon({ eligibility: { audience: "not_stated" } }))).toMatchObject({
      saving: null,
      notCounted: ["eligibility_not_stated"],
    });
  });
});

describe("assessCoupon conditions", () => {
  it("doesn't count a code whose minimum spend is above this price, or whose reduction is unstated or too large", () => {
    expect(assess(coupon({ minimumSpendMinor: 10000 }))?.notCounted).toEqual(["minimum_spend_not_met"]);
    expect(assess(coupon({ reduction: null }))?.notCounted).toEqual(["reduction_not_stated"]);
    expect(assess(coupon({ reduction: { kind: "amount", amountMinor: 8000 } }))?.notCounted).toEqual([
      "reduction_exceeds_price",
    ]);
  });

  it("doesn't count a code unless the price and the code were checked within 24 hours", () => {
    expect(assess(coupon(), { priceFresh: false })?.notCounted).toEqual(["unverified"]);
    expect(assess(coupon(), { checkedAt: new Date(NOW.getTime() - 25 * HOUR) })?.notCounted).toEqual(["unverified"]);
  });

  it("rounds a percentage saving down and omits a code once its end date has passed", () => {
    expect(assess(coupon({ reduction: { kind: "percent", percent: 15 } }), { price: gbp(999) })?.saving).toEqual({
      amount: gbp(149),
      priceWithCode: gbp(850),
    });
    expect(assess(coupon({ expiresOn: "2026-11-25" }))).not.toBeNull();
    expect(assess(coupon({ expiresOn: "2026-11-24" }))).toBeNull();
  });

  it("needs the source to say a code combines with a price it already reduced", () => {
    expect(assess(coupon(), { priceAlreadyReduced: true })?.notCounted).toEqual(["not_combinable"]);
    expect(assess(coupon({ stackable: "yes" }), { priceAlreadyReduced: true })?.notCounted).toEqual([]);
  });
});

describe("assessOfferPromotions", () => {
  const deal: OfferPricing = {
    freshness: "fresh",
    lastVerifiedAt: NOW,
    currentPriceSince: NOW,
    isDeal: true,
    verifiedSaving: {
      currentPrice: gbp(8000),
      comparisonPrice: gbp(10000),
      amount: gbp(2000),
      percent: 20,
      evidence: { kind: "price_history", price: gbp(10000), from: NOW, to: NOW },
    },
  };
  const promotions = (terms: CouponTerms) =>
    assessOfferPromotions({
      coupon: terms,
      cashback: null,
      statedTerms: null,
      lastCheckedAt: NOW,
      price: gbp(8000),
      pricing: deal,
      comparisonPrice: null,
      now: NOW,
    });

  it("combines a Deal's verified saving with a code the source says can be combined", () => {
    expect(promotions(coupon({ stackable: "yes" })).combinedSaving).toEqual({
      code: "TRAIL10",
      priceWithCode: gbp(7200),
      amount: gbp(2800),
      percent: 28,
    });
  });

  it("keeps a Deal and a code separate unless the source says they combine", () => {
    for (const stackable of ["no", "not_stated"] as const) {
      const result = promotions(coupon({ stackable }));
      expect(result.combinedSaving).toBeNull();
      expect(result.coupon).toMatchObject({ saving: null, notCounted: ["not_combinable"] });
    }
  });

  it("shows Retailer Cashback apart from the price until it ends, never as part of a saving", () => {
    const withCashback = (expiresOn: string | null) =>
      assessOfferPromotions({
        coupon: null,
        cashback: { amount: { kind: "amount", amountMinor: 3000 }, eligibility: null, redemption: null, expiresOn, source: "Retailer" },
        statedTerms: null,
        lastCheckedAt: NOW,
        price: gbp(8000),
        pricing: deal,
        comparisonPrice: null,
        now: NOW,
      });
    expect(withCashback(null)).toMatchObject({ cashback: { checkedAt: NOW }, combinedSaving: null });
    expect(withCashback("2026-11-24").cashback).toBeNull();
  });
});
