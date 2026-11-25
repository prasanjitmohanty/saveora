import { asc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { assertValidMoney, type Money } from "@/lib/money";
import type { OfferPricing } from "./deals";
import {
  assessRegionalOffer,
  availabilityOrder,
  offerDelivery,
  type OfferDelivery,
  type RegionalOffer,
  type VatBasis,
} from "./delivery";
import { listBundleContents, listBundlesIncluding, type BundleItemView, type BundleSummary } from "./bundles";
import { assessOffers, parentCategories, selectShopperVisibleOffers } from "./pricing";
import { assessOfferPromotions, priceWithCountedCoupon, type OfferPromotions } from "./promotions";
import { checkRetailerUrl } from "./rules";
import {
  categories,
  products,
  retailerOffers,
  retailers,
  type DeliveryRegion,
  type PublicationState,
  type StockStatus,
} from "./schema";

export type { DeliveryRegion, PublicationState, StockStatus };

export type RetailerInput = {
  slug: string;
  name: string;
  /** Hostnames whose https URLs (including subdomains) may be used for this retailer's offers. */
  approvedDomains?: string[];
};

export type ProductInput = {
  slug: string;
  brand: string;
  name: string;
  gtin?: string | null;
  mpn?: string | null;
  variantAttributes?: Record<string, string>;
  /** Slug of a category in the controlled taxonomy. */
  categorySlug?: string | null;
};

export type RetailerOfferInput = {
  productSlug: string;
  retailerSlug: string;
  source: string;
  externalId: string;
  price: Money;
  stockStatus: StockStatus;
  lastCheckedAt: Date;
  /** Defaults to "draft" for new offers; existing offers keep their state when omitted. */
  publicationState?: PublicationState;
};

export type ProductSummary = {
  slug: string;
  brand: string;
  name: string;
  variantAttributes: Record<string, string>;
};

export type ProductDetails = ProductSummary & {
  gtin: string | null;
  mpn: string | null;
};

/**
 * Where a shopper can buy a Retailer Offer: the retailer's product page on one
 * of its approved domains. `affiliate` is true when the offer has an Affiliate
 * Link (attribution is added by the click-through redirect, #10); otherwise it
 * is a Direct Retailer Link that earns no commission. It never affects order.
 */
export type RetailerLink = { url: string; affiliate: boolean };

export type RetailerOfferView = {
  id: string;
  retailer: { slug: string; name: string };
  price: Money;
  /** Whether the price includes VAT; `not_stated` unless the source said. */
  vatBasis: VatBasis;
  stockStatus: StockStatus;
  lastCheckedAt: Date;
  /** Availability and known delivery cost per launch nation, and the source's stated restrictions. */
  delivery: OfferDelivery;
  /** Null when the offer has no retailer URL on an approved domain. */
  link: RetailerLink | null;
  /** Freshness of the current price, its verified saving and whether it is a Deal. */
  pricing: OfferPricing;
  /** Coupon, cashback and stated terms, and whether a coupon's saving counts; never part of `pricing` or Deal status. */
  promotions: OfferPromotions;
  /** Delivery to the shopper's chosen nation, with a delivered total only when it is known; null without a choice. */
  regional: RegionalOffer | null;
};

export type ProductPage = {
  product: ProductDetails;
  category: { slug: string; name: string; parent: { slug: string; name: string } | null } | null;
  /**
   * Published, unexpired Retailer Offers ordered by current price, cheapest
   * first (then retailer name); affiliate status never changes the order.
   * With a chosen nation, offers that deliver there come first, then those
   * whose delivery there isn't confirmed, then those that don't deliver there
   * (each still by price). Delivered totals never change the order.
   */
  offers: RetailerOfferView[];
  /** What the Product includes when it is a Bundle; null otherwise. */
  bundleContents: BundleItemView[] | null;
  /** Bundles that include this Product, listed apart from its own offers. */
  includedInBundles: BundleSummary[];
};

/** Creates or updates a retailer identified by its slug. */
export async function saveRetailer(input: RetailerInput): Promise<void> {
  const values = { slug: input.slug, name: input.name, approvedDomains: input.approvedDomains ?? [] };
  await getDb()
    .insert(retailers)
    .values(values)
    .onConflictDoUpdate({
      target: retailers.slug,
      set: { name: values.name, approvedDomains: values.approvedDomains, updatedAt: sql`now()` },
    });
}

/** Creates or updates a Product identified by its slug. */
export async function saveProduct(input: ProductInput): Promise<void> {
  let categoryId: string | null = null;
  if (input.categorySlug) {
    const [category] = await getDb()
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.slug, input.categorySlug));
    if (!category) throw new Error(`Unknown category "${input.categorySlug}".`);
    categoryId = category.id;
  }
  const values = {
    slug: input.slug,
    brand: input.brand,
    name: input.name,
    gtin: input.gtin ?? null,
    mpn: input.mpn ?? null,
    variantAttributes: input.variantAttributes ?? {},
    categoryId,
  };
  await getDb()
    .insert(products)
    .values(values)
    .onConflictDoUpdate({
      target: products.slug,
      set: { ...values, updatedAt: sql`now()` },
    });
}

/**
 * Creates or updates a Retailer Offer identified by its source and external id.
 * The Product and retailer must already exist.
 */
export async function saveRetailerOffer(input: RetailerOfferInput): Promise<void> {
  assertValidMoney(input.price);
  const db = getDb();
  const [product] = await db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.slug, input.productSlug));
  if (!product) throw new Error(`Unknown Product "${input.productSlug}".`);
  const [retailer] = await db
    .select({ id: retailers.id })
    .from(retailers)
    .where(eq(retailers.slug, input.retailerSlug));
  if (!retailer) throw new Error(`Unknown retailer "${input.retailerSlug}".`);

  const values = {
    productId: product.id,
    retailerId: retailer.id,
    source: input.source,
    externalId: input.externalId,
    priceMinor: input.price.amountMinor,
    currency: input.price.currency,
    stockStatus: input.stockStatus,
    lastCheckedAt: input.lastCheckedAt,
    ...(input.publicationState ? { publicationState: input.publicationState } : {}),
  };
  await db
    .insert(retailerOffers)
    .values(values)
    .onConflictDoUpdate({
      target: [retailerOffers.source, retailerOffers.externalId],
      set: { ...values, updatedAt: sql`now()` },
    });
}

/** All Products, ordered for stable display. */
export async function listProducts(): Promise<ProductSummary[]> {
  return getDb()
    .select({
      slug: products.slug,
      brand: products.brand,
      name: products.name,
      variantAttributes: products.variantAttributes,
    })
    .from(products)
    .orderBy(asc(products.brand), asc(products.name), asc(products.slug));
}

export type ProductPageOptions = {
  /** The shopper's chosen delivery nation, if any; never inferred. */
  region?: DeliveryRegion;
  now?: Date;
};

/** The public Product page data at `now`, or null when no Product has the slug. */
export async function getProductPage(slug: string, options: ProductPageOptions = {}): Promise<ProductPage | null> {
  const now = options.now ?? new Date();
  const db = getDb();
  const [product] = await db
    .select({
      id: products.id,
      slug: products.slug,
      brand: products.brand,
      name: products.name,
      gtin: products.gtin,
      mpn: products.mpn,
      variantAttributes: products.variantAttributes,
      categorySlug: categories.slug,
      categoryName: categories.name,
      parentCategorySlug: parentCategories.slug,
      parentCategoryName: parentCategories.name,
    })
    .from(products)
    .leftJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(parentCategories, eq(parentCategories.id, categories.parentId))
    .where(eq(products.slug, slug));
  if (!product) return null;
  const { id: productId, categorySlug, categoryName, parentCategorySlug, parentCategoryName, ...details } = product;

  const offerRows = await selectShopperVisibleOffers(eq(retailerOffers.productId, productId)).orderBy(
    asc(retailerOffers.priceMinor),
    asc(retailers.name),
  );
  const [pricing, links, contents, includedInBundles] = await Promise.all([
    assessOffers(offerRows, now),
    offerRows.length
      ? db
          .select({
            id: retailerOffers.id,
            retailerUrl: retailerOffers.retailerUrl,
            affiliateUrl: retailerOffers.affiliateUrl,
            deliveryRegions: retailerOffers.deliveryRegions,
            nonDeliveryRegions: retailerOffers.nonDeliveryRegions,
            deliveryCosts: retailerOffers.deliveryCosts,
            deliveryRestrictions: retailerOffers.deliveryRestrictions,
            vatBasis: retailerOffers.vatBasis,
            approvedDomains: retailers.approvedDomains,
            coupon: retailerOffers.coupon,
            cashback: retailerOffers.cashback,
            purchaseConditions: retailerOffers.purchaseConditions,
          })
          .from(retailerOffers)
          .innerJoin(retailers, eq(retailers.id, retailerOffers.retailerId))
          .where(
            inArray(
              retailerOffers.id,
              offerRows.map((row) => row.id),
            ),
          )
      : [],
    listBundleContents([productId]),
    listBundlesIncluding(productId),
  ]);
  const linkRows = new Map(links.map((row) => [row.id, row]));

  return {
    product: details,
    category:
      categorySlug && categoryName
        ? {
            slug: categorySlug,
            name: categoryName,
            parent:
              parentCategorySlug && parentCategoryName ? { slug: parentCategorySlug, name: parentCategoryName } : null,
          }
        : null,
    bundleContents: contents.get(productId) ?? null,
    includedInBundles,
    offers: sortForRegion(offerRows.map((row) => {
      const extra = linkRows.get(row.id)!;
      const url = extra.retailerUrl?.trim();
      const currency = row.currency as Money["currency"];
      const price: Money = { amountMinor: row.priceMinor, currency };
      const offerPricing = pricing.get(row.id)!;
      const delivery = offerDelivery({
        deliversTo: extra.deliveryRegions,
        doesNotDeliverTo: extra.nonDeliveryRegions,
        costs: extra.deliveryCosts,
        restrictions: extra.deliveryRestrictions,
      });
      const promotions = assessOfferPromotions({
        coupon: extra.coupon,
        cashback: extra.cashback,
        statedTerms: extra.purchaseConditions,
        lastCheckedAt: row.lastCheckedAt,
        price,
        pricing: offerPricing,
        comparisonPrice: row.comparisonPriceMinor === null ? null : { amountMinor: row.comparisonPriceMinor, currency },
        now,
      });
      return {
        id: row.id,
        retailer: { slug: row.retailerSlug, name: row.retailerName },
        price,
        vatBasis: extra.vatBasis,
        stockStatus: row.stockStatus,
        lastCheckedAt: row.lastCheckedAt,
        delivery,
        link:
          url && checkRetailerUrl(url, extra.approvedDomains) === "ok"
            ? { url, affiliate: Boolean(extra.affiliateUrl?.trim()) }
            : null,
        pricing: offerPricing,
        promotions,
        regional: options.region
          ? assessRegionalOffer({ delivery, region: options.region, price, priceWithCode: priceWithCountedCoupon(promotions) })
          : null,
      };
    })),
  };
}

/** Stable: keeps the price order within offers that deliver, aren't confirmed, or don't deliver to the chosen nation. */
function sortForRegion(offers: RetailerOfferView[]): RetailerOfferView[] {
  return offers
    .map((offer, index) => ({ offer, index }))
    .sort(
      (a, b) =>
        (a.offer.regional ? availabilityOrder[a.offer.regional.availability] : 0) -
          (b.offer.regional ? availabilityOrder[b.offer.regional.availability] : 0) || a.index - b.index,
    )
    .map(({ offer }) => offer);
}

/** Shopper-facing name of a Product, e.g. "Lumio Aero Wireless Headphones". */
export function productDisplayName(product: Pick<ProductSummary, "brand" | "name">): string {
  return `${product.brand} ${product.name}`;
}

/** Variant attributes as [attribute, value] pairs in a stable, alphabetical order. */
export function variantAttributeEntries(
  product: Pick<ProductSummary, "variantAttributes">,
): [attribute: string, value: string][] {
  return Object.entries(product.variantAttributes).sort(([a], [b]) => a.localeCompare(b, "en-GB"));
}

/** Variant attribute values in a stable order, e.g. "1 litre, Brushed steel". */
export function variantSummary(product: Pick<ProductSummary, "variantAttributes">): string {
  return variantAttributeEntries(product)
    .map(([, value]) => value)
    .join(", ");
}
