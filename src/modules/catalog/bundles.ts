// Bundles: a Bundle's purchasable unit is a Product whose `bundle_items` list
// the Products and quantities it includes; its Retailer Offers are the Bundle.
// These reads let pages show a Bundle's contents and find the Bundles that
// include a Product, always as separate offers (see ADR 0004).
import { and, asc, count, eq, inArray, min } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb } from "@/db/client";
import type { Money } from "@/lib/money";
import { isShopperVisible } from "./pricing";
import { bundleItems, products, retailerOffers } from "./schema";

export type BundleProduct = { slug: string; brand: string; name: string; variantAttributes: Record<string, string> };

/** One line of a Bundle's contents, e.g. 2 × a Product. */
export type BundleItemView = { quantity: number; product: BundleProduct };

/** A Bundle that includes a Product, with its cheapest shopper-visible price. */
export type BundleSummary = {
  product: BundleProduct;
  contents: BundleItemView[];
  lowestPrice: Money;
  offerCount: number;
};

const itemProducts = alias(products, "item_products");

/** The contents of each given Product that is a Bundle, in listed order. */
export async function listBundleContents(productIds: string[]): Promise<Map<string, BundleItemView[]>> {
  const contents = new Map<string, BundleItemView[]>();
  if (!productIds.length) return contents;
  const rows = await getDb()
    .select({
      bundleProductId: bundleItems.bundleProductId,
      quantity: bundleItems.quantity,
      slug: itemProducts.slug,
      brand: itemProducts.brand,
      name: itemProducts.name,
      variantAttributes: itemProducts.variantAttributes,
    })
    .from(bundleItems)
    .innerJoin(itemProducts, eq(itemProducts.id, bundleItems.itemProductId))
    .where(inArray(bundleItems.bundleProductId, productIds))
    .orderBy(asc(bundleItems.bundleProductId), asc(bundleItems.position));
  for (const { bundleProductId, quantity, ...product } of rows) {
    contents.set(bundleProductId, [...(contents.get(bundleProductId) ?? []), { quantity, product }]);
  }
  return contents;
}

/** Bundles that include a Product and have shopper-visible offers, cheapest first. */
export async function listBundlesIncluding(productId: string): Promise<BundleSummary[]> {
  const rows = await getDb()
    .select({
      id: products.id,
      slug: products.slug,
      brand: products.brand,
      name: products.name,
      variantAttributes: products.variantAttributes,
      lowestPriceMinor: min(retailerOffers.priceMinor),
      offerCount: count(retailerOffers.id),
    })
    .from(bundleItems)
    .innerJoin(products, eq(products.id, bundleItems.bundleProductId))
    .innerJoin(retailerOffers, eq(retailerOffers.productId, products.id))
    .where(and(eq(bundleItems.itemProductId, productId), isShopperVisible()))
    .groupBy(products.id)
    .orderBy(asc(min(retailerOffers.priceMinor)), asc(products.slug));
  const contents = await listBundleContents(rows.map((row) => row.id));
  return rows.map(({ id, lowestPriceMinor, offerCount, ...product }) => ({
    product,
    contents: contents.get(id) ?? [],
    lowestPrice: { amountMinor: lowestPriceMinor ?? 0, currency: "GBP" },
    offerCount,
  }));
}
