// Promotion terms on Retailer Offers: Coupon Codes and Retailer Cashback.
// Pure rules decide whether a coupon's saving counts — its code, terms and
// evidence are known, every shopper can use it, and it can be combined with
// any reduction the current price already includes — and, if so, the price
// with the code. Anything uncertain is shown as stated, never counted.
// Retailer Cashback is never taken off a price. Coupons and cashback never
// change Deal status (ADR 0004). Callers pass `now`.
import { londonDate } from "@/lib/london-time";
import { parsePounds, type Money } from "@/lib/money";
import { FRESHNESS_WINDOW_MS, type OfferPricing } from "./deals";

/** A promised reduction or cashback: a fixed amount (pence) or a whole percent of the price. */
export type PromotionValue = { kind: "amount"; amountMinor: number } | { kind: "percent"; percent: number };

/** Who may use a Coupon Code. Only `everyone` lets its saving count. */
export type CouponEligibility =
  | { audience: "everyone" }
  /** Only some shoppers, e.g. "New customers only" or "App only". */
  | { audience: "restricted"; restriction: string }
  | { audience: "not_stated" };

/** Whether the source says the code can be combined with the current price and other promotions. */
export type Stackability = "yes" | "no" | "not_stated";
export const stackabilities = ["yes", "no", "not_stated"] as const satisfies readonly Stackability[];

/** A Coupon Code and its terms as the source stated them, stored on the Retailer Offer. */
export type CouponTerms = {
  code: string;
  /** Null when the source didn't state the reduction in a form we can apply. */
  reduction: PromotionValue | null;
  minimumSpendMinor: number | null;
  eligibility: CouponEligibility;
  stackable: Stackability;
  /** Other usage terms, as stated. */
  terms: string | null;
  /** The last London date the code can be used. */
  expiresOn: string | null;
  /** Where the code came from: an Editor's stated source, or the Feed Source's provenance. */
  source: string;
};

/**
 * Retailer Cashback: a retailer-funded amount paid back after purchase under
 * its eligibility and redemption terms. Never taken off a price, never part
 * of a saving or a Deal.
 */
export type CashbackTerms = {
  amount: PromotionValue;
  /** Who can claim, as stated; null when not supplied. */
  eligibility: string | null;
  /** How and when it is claimed and paid, as stated; null when not supplied. */
  redemption: string | null;
  /** The last London date it can be earned. */
  expiresOn: string | null;
  source: string;
};

export type CashbackView = { terms: CashbackTerms; checkedAt: Date };

/** Why a coupon's saving isn't counted, in display order. */
export const couponNotCountedReasons = [
  "restricted",
  "eligibility_not_stated",
  "reduction_not_stated",
  "minimum_spend_not_met",
  "reduction_exceeds_price",
  "not_combinable",
  "unverified",
] as const;
export type CouponNotCountedReason = (typeof couponNotCountedReasons)[number];

export type CouponAssessment = {
  terms: CouponTerms;
  /** When the offer, and so its coupon, was last checked against its source. */
  checkedAt: Date;
  /** The verified saving with the code and the resulting price; null when it doesn't count. */
  saving: { amount: Money; priceWithCode: Money } | null;
  notCounted: CouponNotCountedReason[];
};

export type CouponInput = {
  coupon: CouponTerms | null;
  checkedAt: Date;
  price: Money;
  /** The current price was observed within the freshness window. */
  priceFresh: boolean;
  /** The current price already includes a reduction (a verified saving or a stated comparison price). */
  priceAlreadyReduced: boolean;
  now: Date;
};

/** Reads an amount like "5.00" (or "£5") or a whole percentage from 1% to 99% like "10%"; null for anything else. */
export function parsePromotionValue(input: string): PromotionValue | null {
  const text = input.trim();
  const percent = /^(\d{1,3})\s*%$/.exec(text);
  if (percent) {
    const value = Number(percent[1]);
    return value >= 1 && value <= 99 ? { kind: "percent", percent: value } : null;
  }
  const amountMinor = parsePounds(text);
  return amountMinor !== null && amountMinor > 0 ? { kind: "amount", amountMinor } : null;
}

/** The reduction a promotion value gives on a price, rounded down so it is never overstated. */
export function promotionAmount(value: PromotionValue, price: Money): Money {
  const amountMinor =
    value.kind === "amount" ? value.amountMinor : Math.floor((price.amountMinor * value.percent) / 100);
  return { amountMinor, currency: price.currency };
}

/**
 * A coupon as shoppers should see it at `now`: null when there is none or it
 * has expired; otherwise its terms, and its saving only when the saving is
 * verified and applies to every shopper buying this offer at this price.
 */
export function assessCoupon(input: CouponInput): CouponAssessment | null {
  const { coupon, price, now } = input;
  if (!coupon) return null;
  if (coupon.expiresOn && coupon.expiresOn < londonDate(now)) return null;

  const notCounted: CouponNotCountedReason[] = [];
  if (coupon.eligibility.audience === "restricted") notCounted.push("restricted");
  if (coupon.eligibility.audience === "not_stated") notCounted.push("eligibility_not_stated");
  const amount = coupon.reduction ? promotionAmount(coupon.reduction, price) : null;
  if (!amount) notCounted.push("reduction_not_stated");
  if (coupon.minimumSpendMinor !== null && coupon.minimumSpendMinor > price.amountMinor) {
    notCounted.push("minimum_spend_not_met");
  }
  if (amount && amount.amountMinor >= price.amountMinor) notCounted.push("reduction_exceeds_price");
  if (input.priceAlreadyReduced && coupon.stackable !== "yes") notCounted.push("not_combinable");
  const age = now.getTime() - input.checkedAt.getTime();
  if (!input.priceFresh || age < 0 || age > FRESHNESS_WINDOW_MS) notCounted.push("unverified");

  return {
    terms: coupon,
    checkedAt: input.checkedAt,
    saving:
      notCounted.length || !amount?.amountMinor
        ? null
        : { amount, priceWithCode: { amountMinor: price.amountMinor - amount.amountMinor, currency: price.currency } },
    notCounted,
  };
}

/** An offer's promotions as shoppers see them. */
export type OfferPromotions = {
  coupon: CouponAssessment | null;
  /** Retailer Cashback, shown apart from the price; null when there is none or it has ended. */
  cashback: CashbackView | null;
  /**
   * Purchase conditions and promotion text without structured terms (e.g. a
   * feed's promotion text), shown only as the source stated them.
   */
  statedTerms: string | null;
  /**
   * A Deal's verified saving plus a counted coupon the source says combines
   * with it, against the Deal's comparison price. It never changes Deal status.
   */
  combinedSaving: { code: string; priceWithCode: Money; amount: Money; percent: number } | null;
};

export type OfferPromotionsInput = {
  coupon: CouponTerms | null;
  cashback: CashbackTerms | null;
  statedTerms: string | null;
  /** When the offer was last checked against its source (an Import Run's fetch or an Editor's save). */
  lastCheckedAt: Date;
  price: Money;
  pricing: OfferPricing;
  /** A comparison price stored on the offer, whoever supplied it: the retailer says the price is reduced. */
  comparisonPrice: Money | null;
  now: Date;
};

/** Assesses an offer's promotions against its current price and Deal pricing at `now`. */
export function assessOfferPromotions(input: OfferPromotionsInput): OfferPromotions {
  const { price, pricing } = input;
  const coupon = assessCoupon({
    coupon: input.coupon,
    checkedAt: input.lastCheckedAt,
    price,
    priceFresh: pricing.freshness === "fresh" && !pricing.claimsPausedForReport,
    priceAlreadyReduced:
      pricing.verifiedSaving !== null ||
      (input.comparisonPrice !== null && input.comparisonPrice.amountMinor > price.amountMinor),
    now: input.now,
  });
  const dealSaving = pricing.isDeal ? pricing.verifiedSaving : null;
  const combinedSaving =
    dealSaving && coupon?.saving
      ? {
          code: coupon.terms.code,
          priceWithCode: coupon.saving.priceWithCode,
          amount: {
            amountMinor: dealSaving.amount.amountMinor + coupon.saving.amount.amountMinor,
            currency: price.currency,
          },
          percent: Math.floor(
            ((dealSaving.amount.amountMinor + coupon.saving.amount.amountMinor) * 100) /
              dealSaving.comparisonPrice.amountMinor,
          ),
        }
      : null;
  const cashback =
    input.cashback && !(input.cashback.expiresOn && input.cashback.expiresOn < londonDate(input.now))
      ? { terms: input.cashback, checkedAt: input.lastCheckedAt }
      : null;
  return { coupon, cashback, statedTerms: input.statedTerms?.trim() || null, combinedSaving };
}

/** The price with a Coupon Code, only when the coupon rules count its saving (e.g. for a delivered total). */
export function priceWithCountedCoupon(promotions: OfferPromotions): { code: string; price: Money } | null {
  const { coupon } = promotions;
  return coupon?.saving ? { code: coupon.terms.code, price: coupon.saving.priceWithCode } : null;
}
