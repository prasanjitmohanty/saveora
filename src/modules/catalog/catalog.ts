import { and, asc, eq, gte, isNull, or, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { londonDate } from "@/lib/london-time";
import { assertValidMoney, type Money } from "@/lib/money";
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

export type RetailerOfferView = {
  id: string;
  retailer: { slug: string; name: string };
  price: Money;
  stockStatus: StockStatus;
  lastCheckedAt: Date;
};

export type ProductPage = {
  product: ProductDetails;
  /** Published, unexpired Retailer Offers ordered by current price, cheapest first. */
  offers: RetailerOfferView[];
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

/** The public Product page data, or null when no Product has the slug. */
export async function getProductPage(slug: string): Promise<ProductPage | null> {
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
    })
    .from(products)
    .where(eq(products.slug, slug));
  if (!product) return null;
  const { id: productId, ...details } = product;

  const offerRows = await db
    .select({
      id: retailerOffers.id,
      retailerSlug: retailers.slug,
      retailerName: retailers.name,
      priceMinor: retailerOffers.priceMinor,
      currency: retailerOffers.currency,
      stockStatus: retailerOffers.stockStatus,
      lastCheckedAt: retailerOffers.lastCheckedAt,
    })
    .from(retailerOffers)
    .innerJoin(retailers, eq(retailers.id, retailerOffers.retailerId))
    .where(
      and(
        eq(retailerOffers.productId, productId),
        eq(retailerOffers.publicationState, "published"),
        or(isNull(retailerOffers.expiresOn), gte(retailerOffers.expiresOn, londonDate())),
      ),
    )
    .orderBy(asc(retailerOffers.priceMinor), asc(retailers.name));

  return {
    product: details,
    offers: offerRows.map((row) => ({
      id: row.id,
      retailer: { slug: row.retailerSlug, name: row.retailerName },
      price: { amountMinor: row.priceMinor, currency: row.currency as Money["currency"] },
      stockStatus: row.stockStatus,
      lastCheckedAt: row.lastCheckedAt,
    })),
  };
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
