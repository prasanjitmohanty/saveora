// The pricing read model: derives each shopper-visible Retailer Offer's
// freshness, verified saving and Deal status from its Price Observations, its
// stored comparison price and its category's Deal Rule. Deal status is
// computed on read: it depends on the current time (24-hour freshness,
// lookback windows) and on the configured Deal Rules, so a stored status would
// go stale between writes.
import { and, desc, eq, gte, inArray, isNull, or, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb } from "@/db/client";
import { londonDate } from "@/lib/london-time";
import type { Money } from "@/lib/money";
import { dealRuleFor, loadDealRules, type DealRules } from "./deal-rules";
import { assessOfferPricing, type DealRule, type OfferPricing, type PriceObservationSpan } from "./deals";
import { listOpenReportCounts } from "./reports";
import { categories, priceObservations, products, retailerOffers, retailers } from "./schema";

const DAY_MS = 24 * 60 * 60 * 1000;

/** A shopper-visible Retailer Offer with its derived pricing. */
export type OfferDealStatus = OfferPricing & { offerId: string; productId: string };

/** The parent of a Product's category (the taxonomy has two levels). */
export const parentCategories = alias(categories, "parent_categories");

/** Shopper-visible Retailer Offers are published, unsuppressed, and unexpired (London date). */
export function isShopperVisible(now: Date = new Date()): SQL {
  return and(
    eq(retailerOffers.publicationState, "published"),
    isNull(retailerOffers.suppressedAt),
    or(isNull(retailerOffers.expiresOn), gte(retailerOffers.expiresOn, londonDate(now))),
  )!;
}

/** The columns `assessOffers` needs, selected over offers joined to retailers, Products and categories. */
export const shopperVisibleOfferColumns = {
  id: retailerOffers.id,
  productId: retailerOffers.productId,
  retailerSlug: retailers.slug,
  retailerName: retailers.name,
  priceMinor: retailerOffers.priceMinor,
  currency: retailerOffers.currency,
  stockStatus: retailerOffers.stockStatus,
  lastCheckedAt: retailerOffers.lastCheckedAt,
  comparisonPriceMinor: retailerOffers.comparisonPriceMinor,
  comparisonPriceSource: retailerOffers.comparisonPriceSource,
  comparisonPriceObservedAt: retailerOffers.comparisonPriceObservedAt,
  comparisonPriceOrigin: retailerOffers.comparisonPriceOrigin,
  categorySlug: categories.slug,
  parentCategorySlug: parentCategories.slug,
};

export type PricedOfferRow = {
  id: string;
  priceMinor: number;
  currency: string;
  comparisonPriceMinor: number | null;
  comparisonPriceSource: string | null;
  comparisonPriceObservedAt: Date | null;
  comparisonPriceOrigin: "editor" | "feed" | null;
  categorySlug: string | null;
  parentCategorySlug: string | null;
};

/** Published, unexpired Retailer Offers (what shoppers see) matching `where`, with their pricing inputs. */
export function selectShopperVisibleOffers(where?: SQL, now?: Date) {
  return getDb()
    .select(shopperVisibleOfferColumns)
    .from(retailerOffers)
    .innerJoin(retailers, eq(retailers.id, retailerOffers.retailerId))
    .innerJoin(products, eq(products.id, retailerOffers.productId))
    .leftJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(parentCategories, eq(parentCategories.id, categories.parentId))
    .where(and(isShopperVisible(now), where));
}

const spanColumns = {
  id: priceObservations.id,
  offerId: priceObservations.offerId,
  priceMinor: priceObservations.priceMinor,
  currency: priceObservations.currency,
  firstObservedAt: priceObservations.firstObservedAt,
  lastObservedAt: priceObservations.lastObservedAt,
};

/** Derives freshness, verified saving and Deal status for offers at `now`. */
export async function assessOffers(
  offers: PricedOfferRow[],
  now: Date,
  dealRules?: DealRules,
): Promise<Map<string, OfferPricing>> {
  const assessments = new Map<string, OfferPricing>();
  if (!offers.length) return assessments;
  const config = dealRules ?? (await loadDealRules());
  const rules = new Map<string, DealRule | null>(
    offers.map((offer) => [
      offer.id,
      dealRuleFor(config, offer.categorySlug ? { slug: offer.categorySlug, parentSlug: offer.parentCategorySlug } : null),
    ]),
  );
  const lookbackDays = Math.max(1, ...[...rules.values()].map((rule) => rule?.lookbackDays ?? 1));
  const since = new Date(now.getTime() - lookbackDays * DAY_MS);
  const ids = offers.map((offer) => offer.id);
  const db = getDb();
  const [recent, latest, openReports] = await Promise.all([
    db
      .select(spanColumns)
      .from(priceObservations)
      .where(and(inArray(priceObservations.offerId, ids), gte(priceObservations.lastObservedAt, since))),
    db
      .selectDistinctOn([priceObservations.offerId], spanColumns)
      .from(priceObservations)
      .where(inArray(priceObservations.offerId, ids))
      .orderBy(priceObservations.offerId, desc(priceObservations.lastObservedAt), desc(priceObservations.createdAt)),
    listOpenReportCounts(ids),
  ]);
  const spans = new Map<string, Map<string, PriceObservationSpan>>();
  for (const row of [...recent, ...latest]) {
    const forOffer = spans.get(row.offerId) ?? new Map<string, PriceObservationSpan>();
    forOffer.set(row.id, {
      price: { amountMinor: row.priceMinor, currency: row.currency as Money["currency"] },
      firstObservedAt: row.firstObservedAt,
      lastObservedAt: row.lastObservedAt,
    });
    spans.set(row.offerId, forOffer);
  }

  for (const offer of offers) {
    const currency = offer.currency as Money["currency"];
    const base = assessOfferPricing({
      currentPrice: { amountMinor: offer.priceMinor, currency },
      observations: [...(spans.get(offer.id)?.values() ?? [])],
      comparisonPrice:
        offer.comparisonPriceMinor !== null &&
        offer.comparisonPriceSource !== null &&
        offer.comparisonPriceObservedAt !== null &&
        offer.comparisonPriceOrigin !== null
          ? {
              price: { amountMinor: offer.comparisonPriceMinor, currency },
              source: offer.comparisonPriceSource,
              observedAt: offer.comparisonPriceObservedAt,
              origin: offer.comparisonPriceOrigin,
            }
          : null,
      rule: rules.get(offer.id) ?? null,
      now,
    });
    const hasOpenReport = (openReports.get(offer.id) ?? 0) > 0;
    assessments.set(
      offer.id,
      hasOpenReport
        ? { ...base, verifiedSaving: null, isDeal: false, claimsPausedForReport: true }
        : base,
    );
  }
  return assessments;
}

/**
 * Freshness, verified saving and Deal status of every shopper-visible
 * (published, unexpired) Retailer Offer, optionally only for some Products.
 * This is the query for discovery features: filter on `isDeal`, sort by
 * `verifiedSaving`, and treat `freshness: "stale"` offers as unverified.
 */
export async function listOfferDealStatuses(
  options: { productIds?: string[]; now?: Date } = {},
): Promise<OfferDealStatus[]> {
  const now = options.now ?? new Date();
  if (options.productIds && !options.productIds.length) return [];
  const offers = await selectShopperVisibleOffers(
    options.productIds ? inArray(retailerOffers.productId, options.productIds) : undefined,
  );
  const assessments = await assessOffers(offers, now);
  return offers.map((offer) => ({ offerId: offer.id, productId: offer.productId, ...assessments.get(offer.id)! }));
}
