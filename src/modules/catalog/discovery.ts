// Deal discovery: the read model behind the home feed, search results,
// category pages and retailer pages. They list qualifying Deals only; other
// Retailer Offers appear only on Product pages, as priced alternatives.
//
// Deal status is computed on read (see ./pricing.ts and ADR 0003), but never
// for the whole catalog: SQL first narrows shopper-visible offers to Deal
// candidates — a Deal Rule applies to the Product's category, the current
// price was observed within 24 hours, and there is a higher earlier observed
// price or Editor comparison price in the longest lookback window — together
// with the shopper's filters and search terms. Only those candidates are
// assessed with the pure Deal rules, then ranked (./ranking.ts) and paged in
// memory. The work therefore grows with the number of current price drops,
// not the size of the catalog; if that set outgrows a request, materialise
// Deal status into a read table refreshed by the scheduled ingestion job.
import { and, asc, desc, eq, exists, gt, gte, inArray, isNull, lte, notExists, or, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db/client";
import type { Money } from "@/lib/money";
import { listBundleContents, type BundleItemView } from "./bundles";
import { assessRegionalOffer, offerDelivery, type OfferDelivery, type RegionalOffer, type VatBasis } from "./delivery";
import { loadDealRules } from "./deal-rules";
import { FRESHNESS_WINDOW_MS, type VerifiedSaving } from "./deals";
import {
  assessOffers,
  isShopperVisible,
  parentCategories,
  shopperVisibleOfferColumns,
} from "./pricing";
import { assessOfferPromotions, priceWithCountedCoupon, type OfferPromotions } from "./promotions";
import {
  merchantReliability,
  rankDeals,
  RELEVANCE_TIERS,
  type DealSort,
  type MerchantOfferCounts,
  type RankableDeal,
} from "./ranking";
import {
  categories,
  offerReports,
  priceObservations,
  products,
  retailerOffers,
  retailers,
  type DeliveryRegion,
  type StockStatus,
} from "./schema";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Deals per page; requests can't ask for more than `MAX_DEALS_PAGE_SIZE`. */
export const DEALS_PAGE_SIZE = 12;
const MAX_DEALS_PAGE_SIZE = 48;
const MAX_PRODUCT_MATCHES = 5;

export const availabilityFilters = ["in_stock", "preorder", "out_of_stock"] as const;
/** Stock status filter: "in stock" includes low stock. */
export type AvailabilityFilter = (typeof availabilityFilters)[number];
const availabilityStatuses: Record<AvailabilityFilter, StockStatus[]> = {
  in_stock: ["in_stock", "low_stock"],
  preorder: ["preorder"],
  out_of_stock: ["out_of_stock"],
};

export type DealSearch = {
  /** Search terms: a GTIN, MPN, brand, model or title words. */
  query?: string;
  /** Only Deals on Products in this category or its subcategories. */
  categorySlug?: string;
  retailerSlug?: string;
  minPricePence?: number;
  maxPricePence?: number;
  /** Minimum verified saving, whole percent of the comparison price. */
  minSavingPercent?: number;
  availability?: AvailabilityFilter;
  /**
   * The shopper's chosen delivery nation: only offers the source confirms
   * deliver there (unknown availability is excluded too), each with its
   * delivery there and any delivered total. Never changes ranking.
   */
  region?: DeliveryRegion;
  /** Defaults to `relevance` with a query and `recommended` without one. */
  sort?: DealSort;
  /** 1-based. */
  page?: number;
  pageSize?: number;
  now?: Date;
};

export type DiscoveryProduct = {
  slug: string;
  brand: string;
  name: string;
  variantAttributes: Record<string, string>;
};

/** A qualifying Deal: a fresh Retailer Offer whose verified saving meets its category's Deal Rule. */
export type DealListing = {
  offerId: string;
  product: DiscoveryProduct;
  retailer: { slug: string; name: string };
  price: Money;
  vatBasis: VatBasis;
  stockStatus: StockStatus;
  /** Availability and known delivery cost per launch nation. */
  delivery: OfferDelivery;
  /** Delivery to the chosen nation and any delivered total; null without a chosen nation. */
  regional: RegionalOffer | null;
  verifiedSaving: VerifiedSaving;
  /** When the current price was last observed (within the last 24 hours). */
  lastVerifiedAt: Date;
  /** When the current price was first observed. */
  dealSince: Date | null;
  /** Coupon and cashback terms; they never change the price, the saving or Deal status. */
  promotions: OfferPromotions;
  /** What the Product includes when it is a Bundle; null otherwise. */
  bundleContents: BundleItemView[] | null;
};

export type DealSearchResult = {
  deals: DealListing[];
  /** Deals matching the search and filters, across all pages. */
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  sort: DealSort;
  /**
   * Products the query names exactly (by GTIN, MPN or exact name) that have no
   * Deal in these results, so shoppers can still compare their current prices.
   * Only on the first page.
   */
  productMatches: DiscoveryProduct[];
};

const MAX_QUERY_WORDS = 8;

/**
 * How a query matches Products, as SQL over `products` (see RELEVANCE_TIERS).
 * A partial match needs every query word (split as pg_trgm splits words) to
 * match a full-text token or, by trigram word similarity, the brand and name —
 * so "brand jacket" doesn't find the brand's kettle.
 */
function queryMatch(rawQuery: string) {
  const query = rawQuery.trim().replace(/\s+/g, " ");
  const digits = query.replace(/[\s-]/g, "");
  const gtin = /^\d{8,14}$/.test(digits) ? digits : null;
  const tsQuery = sql`(websearch_to_tsquery('english', ${query}) || websearch_to_tsquery('simple', ${query}))`;
  const identifier = gtin
    ? sql`(lpad(${products.gtin}, 14, '0') = lpad(${gtin}, 14, '0') or upper(${products.mpn}) = upper(${query}))`
    : sql`upper(${products.mpn}) = upper(${query})`;
  const exactName = sql`(${products.searchName} = lower(${query}) or lower(${products.name}) = lower(${query}))`;
  const fullText = sql`${products.searchVector} @@ ${tsQuery}`;
  const words = (query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, MAX_QUERY_WORDS);
  const partial = words.length
    ? and(
        ...words.map(
          (word) =>
            sql`(${products.searchVector} @@ (plainto_tsquery('english', ${word}) || plainto_tsquery('simple', ${word})) or ${word} <% ${products.searchName})`,
        ),
      )!
    : sql`false`;
  return {
    exact: or(identifier, exactName)!,
    any: or(identifier, exactName, fullText, partial)!,
    tier: sql<number>`(case when ${identifier} then ${RELEVANCE_TIERS.identifier} when ${exactName} then ${RELEVANCE_TIERS.exactName} when ${fullText} then ${RELEVANCE_TIERS.text} else ${RELEVANCE_TIERS.partial} end)`.mapWith(
      Number,
    ),
    score: sql<number>`greatest(ts_rank_cd(${products.searchVector}, ${tsQuery}), word_similarity(${query}, ${products.searchName}))`.mapWith(
      Number,
    ),
  };
}

/** Reliability counts for retailers (see `MerchantOfferCounts`). */
async function merchantOfferCounts(retailerIds: string[], now: Date): Promise<Map<string, MerchantOfferCounts>> {
  if (!retailerIds.length) return new Map();
  const verifiedSince = new Date(now.getTime() - FRESHNESS_WINDOW_MS);
  const rows = await getDb()
    .select({
      retailerId: retailerOffers.retailerId,
      checkedOffers: sql<number>`count(*) filter (where ${retailerOffers.publicationState} = 'published' or cardinality(${retailerOffers.publicationHoldReasons}) > 0)`.mapWith(
        Number,
      ),
      reliableOffers: sql<number>`count(*) filter (where ${retailerOffers.publicationState} = 'published' and ${retailerOffers.sourceMissingSince} is null and ${retailerOffers.lastCheckedAt} >= ${verifiedSince})`.mapWith(
        Number,
      ),
    })
    .from(retailerOffers)
    .where(inArray(retailerOffers.retailerId, retailerIds))
    .groupBy(retailerOffers.retailerId);
  return new Map(rows.map(({ retailerId, ...counts }) => [retailerId, counts]));
}

/**
 * Qualifying Deals matching a search, filters and sort, one page at a time.
 * Ranking never considers affiliate status or commission (see ./ranking.ts).
 */
export async function searchDeals(search: DealSearch = {}): Promise<DealSearchResult> {
  const now = search.now ?? new Date();
  const query = search.query?.trim() || null;
  const defaultSort: DealSort = query ? "relevance" : "recommended";
  const sort: DealSort = search.sort && (search.sort !== "relevance" || query) ? search.sort : defaultSort;
  const pageSize = Math.min(Math.max(1, Math.floor(search.pageSize ?? DEALS_PAGE_SIZE)), MAX_DEALS_PAGE_SIZE);
  const page = Math.max(1, Math.floor(search.page ?? 1));
  const match = query ? queryMatch(query) : null;
  const db = getDb();

  const dealRules = await loadDealRules();
  const ruleCategories = Object.keys(dealRules.rules);
  const lookbackDays = Math.max(1, ...Object.values(dealRules.rules).map((rule) => rule.lookbackDays));
  const freshSince = new Date(now.getTime() - FRESHNESS_WINDOW_MS);
  const lookbackSince = new Date(now.getTime() - lookbackDays * DAY_MS);

  const observed = (condition: SQL) =>
    exists(
      db
        .select({ one: sql`1` })
        .from(priceObservations)
        .where(and(eq(priceObservations.offerId, retailerOffers.id), condition)),
    );
  const conditions: (SQL | undefined)[] = [
    isShopperVisible(now),
    isNull(retailerOffers.sourceMissingSince),
    notExists(
      db
        .select({ one: sql`1` })
        .from(offerReports)
        .where(and(eq(offerReports.offerId, retailerOffers.id), eq(offerReports.status, "open"))),
    ),
    or(inArray(categories.slug, ruleCategories), inArray(parentCategories.slug, ruleCategories)),
    observed(
      and(gte(priceObservations.lastObservedAt, freshSince), eq(priceObservations.priceMinor, retailerOffers.priceMinor))!,
    ),
    or(
      observed(
        and(gte(priceObservations.lastObservedAt, lookbackSince), gt(priceObservations.priceMinor, retailerOffers.priceMinor))!,
      ),
      and(
        eq(retailerOffers.comparisonPriceOrigin, "editor"),
        gt(retailerOffers.comparisonPriceMinor, retailerOffers.priceMinor),
        gte(retailerOffers.comparisonPriceObservedAt, lookbackSince),
      ),
    ),
    match?.any,
    search.categorySlug
      ? or(eq(categories.slug, search.categorySlug), eq(parentCategories.slug, search.categorySlug))
      : undefined,
    search.retailerSlug ? eq(retailers.slug, search.retailerSlug) : undefined,
    search.minPricePence !== undefined ? gte(retailerOffers.priceMinor, search.minPricePence) : undefined,
    search.maxPricePence !== undefined ? lte(retailerOffers.priceMinor, search.maxPricePence) : undefined,
    search.availability ? inArray(retailerOffers.stockStatus, availabilityStatuses[search.availability]) : undefined,
    search.region
      ? sql`${retailerOffers.deliveryRegions} @> array[${search.region}]::delivery_region[]`
      : undefined,
  ];

  const candidates = ruleCategories.length
    ? await db
        .select({
          ...shopperVisibleOfferColumns,
          retailerId: retailerOffers.retailerId,
          deliveryRegions: retailerOffers.deliveryRegions,
          nonDeliveryRegions: retailerOffers.nonDeliveryRegions,
          deliveryCosts: retailerOffers.deliveryCosts,
          deliveryRestrictions: retailerOffers.deliveryRestrictions,
          vatBasis: retailerOffers.vatBasis,
          coupon: retailerOffers.coupon,
          cashback: retailerOffers.cashback,
          productSlug: products.slug,
          productBrand: products.brand,
          productName: products.name,
          productVariantAttributes: products.variantAttributes,
          relevanceTier: match ? match.tier : sql<number>`0`.mapWith(Number),
          relevanceScore: match ? match.score : sql<number>`0`.mapWith(Number),
        })
        .from(retailerOffers)
        .innerJoin(retailers, eq(retailers.id, retailerOffers.retailerId))
        .innerJoin(products, eq(products.id, retailerOffers.productId))
        .leftJoin(categories, eq(categories.id, products.categoryId))
        .leftJoin(parentCategories, eq(parentCategories.id, categories.parentId))
        .where(and(...conditions))
    : [];

  const [pricing, merchants] = await Promise.all([
    assessOffers(candidates, now, dealRules),
    merchantOfferCounts([...new Set(candidates.map((offer) => offer.retailerId))], now),
  ]);

  type Ranked = RankableDeal & { listing: Omit<DealListing, "bundleContents">; productId: string };
  const deals: Ranked[] = [];
  for (const offer of candidates) {
    const assessed = pricing.get(offer.id)!;
    const saving = assessed.verifiedSaving;
    if (!assessed.isDeal || assessed.freshness !== "fresh" || !saving || !assessed.lastVerifiedAt) continue;
    if (search.minSavingPercent !== undefined && saving.percent < search.minSavingPercent) continue;
    const price: Money = { amountMinor: offer.priceMinor, currency: offer.currency as Money["currency"] };
    const promotions = assessOfferPromotions({
      coupon: offer.coupon,
      cashback: offer.cashback,
      statedTerms: null,
      lastCheckedAt: offer.lastCheckedAt,
      price,
      pricing: assessed,
      comparisonPrice:
        offer.comparisonPriceMinor === null ? null : { amountMinor: offer.comparisonPriceMinor, currency: price.currency },
      now,
    });
    const delivery = offerDelivery({
      deliversTo: offer.deliveryRegions,
      doesNotDeliverTo: offer.nonDeliveryRegions,
      costs: offer.deliveryCosts,
      restrictions: offer.deliveryRestrictions,
    });
    deals.push({
      id: offer.id,
      productId: offer.productId,
      savingPercent: saving.percent,
      savingAmountMinor: saving.amount.amountMinor,
      dealSince: assessed.currentPriceSince,
      merchantReliability: merchantReliability(
        merchants.get(offer.retailerId) ?? { checkedOffers: 0, reliableOffers: 0 },
      ),
      relevance: match ? { tier: offer.relevanceTier, score: offer.relevanceScore } : null,
      listing: {
        offerId: offer.id,
        product: {
          slug: offer.productSlug,
          brand: offer.productBrand,
          name: offer.productName,
          variantAttributes: offer.productVariantAttributes,
        },
        retailer: { slug: offer.retailerSlug, name: offer.retailerName },
        price,
        vatBasis: offer.vatBasis,
        stockStatus: offer.stockStatus,
        delivery,
        regional: search.region
          ? assessRegionalOffer({ delivery, region: search.region, price, priceWithCode: priceWithCountedCoupon(promotions) })
          : null,
        verifiedSaving: saving,
        lastVerifiedAt: assessed.lastVerifiedAt,
        dealSince: assessed.currentPriceSince,
        promotions,
      },
    });
  }

  const ranked = rankDeals(deals, sort, now);
  const pageCount = Math.ceil(ranked.length / pageSize);
  const productMatches =
    match && page === 1
      ? (
          await db
            .select({
              id: products.id,
              slug: products.slug,
              brand: products.brand,
              name: products.name,
              variantAttributes: products.variantAttributes,
            })
            .from(products)
            .where(match.exact)
            .orderBy(desc(match.tier), asc(products.searchName), asc(products.slug))
            .limit(MAX_PRODUCT_MATCHES)
        )
          .filter((product) => !deals.some((deal) => deal.productId === product.id))
          .map(({ slug, brand, name, variantAttributes }) => ({ slug, brand, name, variantAttributes }))
      : [];

  const pageDeals = ranked.slice((page - 1) * pageSize, page * pageSize);
  const contents = await listBundleContents([...new Set(pageDeals.map((deal) => deal.productId))]);
  return {
    deals: pageDeals.map((deal) => ({ ...deal.listing, bundleContents: contents.get(deal.productId) ?? null })),
    total: ranked.length,
    page,
    pageSize,
    pageCount,
    sort,
    productMatches,
  };
}

// ---------------------------------------------------------------------------
// Browsing: categories, retailers and indexable pages

export type CategoryNode = { slug: string; name: string; children: { slug: string; name: string }[] };

/** The controlled taxonomy as a tree, in display order. */
export async function listCategoryTree(): Promise<CategoryNode[]> {
  const rows = await getDb()
    .select({ id: categories.id, slug: categories.slug, name: categories.name, parentId: categories.parentId })
    .from(categories)
    .orderBy(asc(categories.position), asc(categories.name));
  return rows
    .filter((row) => row.parentId === null)
    .map((parent) => ({
      slug: parent.slug,
      name: parent.name,
      children: rows.filter((row) => row.parentId === parent.id).map(({ slug, name }) => ({ slug, name })),
    }));
}

export type CategoryPage = CategoryNode & { parent: { slug: string; name: string } | null };

/** A category with its parent and subcategories, or null for an unknown slug. */
export async function getCategory(slug: string): Promise<CategoryPage | null> {
  const db = getDb();
  const [category] = await db
    .select({
      id: categories.id,
      slug: categories.slug,
      name: categories.name,
      parentSlug: parentCategories.slug,
      parentName: parentCategories.name,
    })
    .from(categories)
    .leftJoin(parentCategories, eq(parentCategories.id, categories.parentId))
    .where(eq(categories.slug, slug));
  if (!category) return null;
  const children = await db
    .select({ slug: categories.slug, name: categories.name })
    .from(categories)
    .where(eq(categories.parentId, category.id))
    .orderBy(asc(categories.position), asc(categories.name));
  return {
    slug: category.slug,
    name: category.name,
    parent: category.parentSlug && category.parentName ? { slug: category.parentSlug, name: category.parentName } : null,
    children,
  };
}

export type RetailerSummary = { slug: string; name: string };

/** A retailer by slug, or null. */
export async function getRetailer(slug: string): Promise<RetailerSummary | null> {
  const [retailer] = await getDb()
    .select({ slug: retailers.slug, name: retailers.name })
    .from(retailers)
    .where(eq(retailers.slug, slug));
  return retailer ?? null;
}

/** Products with at least one shopper-visible Retailer Offer (indexable Product pages), with their last change. */
export async function listIndexableProducts(): Promise<{ slug: string; lastModified: Date }[]> {
  return getDb()
    .select({
      slug: products.slug,
      lastModified: sql<Date>`greatest(${products.updatedAt}, max(${retailerOffers.updatedAt}))`.mapWith(
        (value: string | Date) => new Date(value),
      ),
    })
    .from(products)
    .innerJoin(retailerOffers, eq(retailerOffers.productId, products.id))
    .where(isShopperVisible())
    .groupBy(products.id)
    .orderBy(asc(products.slug));
}
