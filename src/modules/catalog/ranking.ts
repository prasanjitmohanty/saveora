// Discovery ranking: the one place that decides the order Deals are listed in.
// Every input is shown to shoppers or derived from verified data (Deal Rules,
// Price Observations, publication checks). Affiliate status and commission are
// deliberately not inputs: a Deal with a Direct Retailer Link ranks exactly as
// it would with an Affiliate Link. "How we rank" (src/app/how-we-rank) explains
// this formula to shoppers; keep the two in step.

export type DealSort = "relevance" | "recommended" | "newest" | "saving";

/** Weights of the recommended (default, no search query) order. They sum to 1. */
export const RANKING_WEIGHTS = { dealQuality: 0.4, freshness: 0.35, merchantReliability: 0.25 } as const;

/** A verified saving of this percentage or more earns full Deal quality marks. */
export const DEAL_QUALITY_FULL_MARKS_PERCENT = 50;

/** A Deal's freshness falls linearly from 1, when its price starts, to 0 this many days later. */
export const FRESHNESS_HORIZON_DAYS = 14;

/** How well a search query matched a Product; higher tiers always rank first. */
export const RELEVANCE_TIERS = {
  /** The query is the Product's GTIN or MPN. */
  identifier: 3,
  /** The query is the Product's exact name, with or without its brand. */
  exactName: 2,
  /** Full-text match on brand, model and title words (and identifiers, variant values). */
  text: 1,
  /** Partial or misspelt match (trigram word similarity) on brand and name. */
  partial: 0,
} as const;

export type Relevance = { tier: number; score: number };

/**
 * Merchant reliability counts for one retailer: offers it supplied that we
 * checked (published, or held back by our publication checks), and those that
 * are published, still supplied, and verified within the last 24 hours.
 */
export type MerchantOfferCounts = { checkedOffers: number; reliableOffers: number };

/**
 * The share of a retailer's checked offers that are reliable, smoothed with
 * one reliable and one unreliable offer ((reliable + 1) / (checked + 2)) so a
 * retailer with few offers starts near one half rather than at 0 or 1.
 */
export function merchantReliability(counts: MerchantOfferCounts): number {
  return (counts.reliableOffers + 1) / (counts.checkedOffers + 2);
}

export type RankableDeal = {
  id: string;
  /** Verified saving, whole percent of the comparison price. */
  savingPercent: number;
  savingAmountMinor: number;
  /** When the Deal's current price was first observed. */
  dealSince: Date | null;
  /** 0–1, from `merchantReliability`. */
  merchantReliability: number;
  /** How the Deal's Product matched the search query; null without a query. */
  relevance: Relevance | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** 0–1: weighted Deal quality (verified saving %), freshness (Deal age) and merchant reliability. */
export function recommendedScore(deal: RankableDeal, now: Date): number {
  const quality = clamp(deal.savingPercent / DEAL_QUALITY_FULL_MARKS_PERCENT);
  const ageDays = deal.dealSince ? (now.getTime() - deal.dealSince.getTime()) / DAY_MS : Infinity;
  const freshness = clamp(1 - ageDays / FRESHNESS_HORIZON_DAYS);
  return (
    RANKING_WEIGHTS.dealQuality * quality +
    RANKING_WEIGHTS.freshness * freshness +
    RANKING_WEIGHTS.merchantReliability * clamp(deal.merchantReliability)
  );
}

/** Deals in the order of `sort`. Ties fall back to the recommended order, then to id so pages are stable. */
export function rankDeals<T extends RankableDeal>(deals: T[], sort: DealSort, now: Date): T[] {
  const scores = new Map(deals.map((deal) => [deal.id, recommendedScore(deal, now)]));
  const recommended = (a: T, b: T) => scores.get(b.id)! - scores.get(a.id)!;
  const byId = (a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const compare: Record<DealSort, (a: T, b: T) => number> = {
    relevance: (a, b) =>
      (b.relevance?.tier ?? -1) - (a.relevance?.tier ?? -1) ||
      (b.relevance?.score ?? 0) - (a.relevance?.score ?? 0) ||
      recommended(a, b),
    recommended,
    newest: (a, b) => (b.dealSince?.getTime() ?? -Infinity) - (a.dealSince?.getTime() ?? -Infinity) || recommended(a, b),
    saving: (a, b) => b.savingPercent - a.savingPercent || b.savingAmountMinor - a.savingAmountMinor || recommended(a, b),
  };
  return [...deals].sort((a, b) => compare[sort](a, b) || byId(a, b));
}
