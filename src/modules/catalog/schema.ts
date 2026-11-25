import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const stockStatuses = ["in_stock", "low_stock", "out_of_stock", "preorder", "unknown"] as const;
export type StockStatus = (typeof stockStatuses)[number];

export const stockStatusEnum = pgEnum("stock_status", stockStatuses);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

export const retailers = pgTable("retailers", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  ...timestamps,
});

/**
 * A Product is a distinct item or variant. Stable identifiers (GTIN, MPN) are
 * nullable because some sources lack them, but are unique when present.
 */
export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull().unique(),
    brand: text("brand").notNull(),
    name: text("name").notNull(),
    gtin: text("gtin"),
    mpn: text("mpn"),
    variantAttributes: jsonb("variant_attributes")
      .$type<Record<string, string>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("products_gtin_unique").on(table.gtin).where(sql`${table.gtin} is not null`),
    uniqueIndex("products_brand_mpn_unique")
      .on(table.brand, table.mpn)
      .where(sql`${table.mpn} is not null`),
    check("products_gtin_format", sql`${table.gtin} ~ '^[0-9]{8,14}$'`),
  ],
);

/**
 * A Retailer Offer is one retailer's purchasable offer for a Product.
 * `source` + `externalId` identify the offer in the system that supplied it
 * (a feed, a fixture, …) so repeated imports update rather than duplicate.
 */
export const retailerOffers = pgTable(
  "retailer_offers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    retailerId: uuid("retailer_id")
      .notNull()
      .references(() => retailers.id, { onDelete: "restrict" }),
    source: text("source").notNull(),
    externalId: text("external_id").notNull(),
    priceMinor: integer("price_minor").notNull(),
    currency: text("currency").notNull().default("GBP"),
    stockStatus: stockStatusEnum("stock_status").notNull().default("unknown"),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("retailer_offers_source_external_id_unique").on(table.source, table.externalId),
    index("retailer_offers_product_id_idx").on(table.productId),
    index("retailer_offers_retailer_id_idx").on(table.retailerId),
    check("retailer_offers_price_minor_non_negative", sql`${table.priceMinor} >= 0`),
    check("retailer_offers_currency_gbp", sql`${table.currency} = 'GBP'`),
  ],
);
