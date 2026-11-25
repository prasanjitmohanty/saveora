import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import type { CashbackTerms, CouponTerms } from "./promotions";
import { vatBases } from "./vat";

export const stockStatuses = ["in_stock", "low_stock", "out_of_stock", "preorder", "unknown"] as const;
export type StockStatus = (typeof stockStatuses)[number];

export const stockStatusEnum = pgEnum("stock_status", stockStatuses);

/** Only `published` Retailer Offers are shown to shoppers. */
export const publicationStates = ["draft", "published", "unpublished"] as const;
export type PublicationState = (typeof publicationStates)[number];

export const publicationStateEnum = pgEnum("publication_state", publicationStates);

/** Whether a Retailer Offer was entered by an Editor (a Manual Offer) or imported from a Feed Source. */
export const offerOrigins = ["editor", "feed"] as const;
export type OfferOrigin = (typeof offerOrigins)[number];

export const offerOriginEnum = pgEnum("offer_origin", offerOrigins);

/** The UK nations a Retailer Offer can deliver to. */
export const deliveryRegions = ["england", "scotland", "wales", "northern_ireland"] as const;
export type DeliveryRegion = (typeof deliveryRegions)[number];

export const deliveryRegionEnum = pgEnum("delivery_region", deliveryRegions);

export const vatBasisEnum = pgEnum("vat_basis", vatBases);

/** PostgreSQL full-text search document. */
const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  },
});

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

/**
 * The controlled category taxonomy. Launch categories are inserted by a
 * migration; `parentId` is null for top-level categories.
 */
export const categories = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    parentId: uuid("parent_id").references((): AnyPgColumn => categories.id, { onDelete: "restrict" }),
    position: integer("position").notNull().default(0),
    ...timestamps,
  },
  (table) => [index("categories_parent_id_idx").on(table.parentId)],
);

export const retailers = pgTable("retailers", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  /** Hostnames (and their subdomains) that the retailer's product URLs may use. */
  approvedDomains: text("approved_domains").array().notNull().default(sql`'{}'::text[]`),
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
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "restrict" }),
    /** Lower-cased "brand name", for exact-name and trigram (partial, misspelt) search. */
    searchName: text("search_name").generatedAlwaysAs(sql`lower(brand || ' ' || name)`),
    /**
     * Full-text search document: identifiers and brand weigh most, then the
     * name (model and title words), then variant attribute values.
     */
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      sql`setweight(to_tsvector('simple'::regconfig, coalesce(gtin, '') || ' ' || coalesce(mpn, '')), 'A') || setweight(to_tsvector('english'::regconfig, brand), 'A') || setweight(to_tsvector('english'::regconfig, name), 'B') || setweight(jsonb_to_tsvector('english'::regconfig, variant_attributes, '["string"]'::jsonb), 'C')`,
    ),
    ...timestamps,
  },
  (table) => [
    index("products_category_id_idx").on(table.categoryId),
    // Search: exact identifiers (GTINs compared as GTIN-14), exact names, full text and trigrams.
    index("products_gtin14_idx").on(sql`lpad(${table.gtin}, 14, '0')`),
    index("products_mpn_upper_idx").on(sql`upper(${table.mpn})`),
    index("products_search_name_idx").on(table.searchName),
    index("products_name_lower_idx").on(sql`lower(${table.name})`),
    index("products_search_vector_idx").using("gin", table.searchVector),
    index("products_search_name_trgm_idx").using("gin", table.searchName.op("gin_trgm_ops")),
    uniqueIndex("products_gtin_unique").on(table.gtin).where(sql`${table.gtin} is not null`),
    uniqueIndex("products_brand_mpn_unique")
      .on(table.brand, table.mpn)
      .where(sql`${table.mpn} is not null`),
    check("products_gtin_format", sql`${table.gtin} ~ '^[0-9]{8,14}$'`),
  ],
);

/**
 * The contents of a Bundle. A Bundle's purchasable unit is recorded as a
 * Product (with its own identifiers, e.g. a multipack GTIN) whose rows here
 * list the Products and quantities it includes; its Retailer Offers are the
 * Bundle. A Bundle's price is compared only with offers for the same Bundle
 * Product and their own Price Observations, never with its items' prices.
 * Bundles don't nest. See ADR 0004.
 */
export const bundleItems = pgTable(
  "bundle_items",
  {
    bundleProductId: uuid("bundle_product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    itemProductId: uuid("item_product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull(),
    position: integer("position").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.bundleProductId, table.itemProductId] }),
    index("bundle_items_item_product_idx").on(table.itemProductId),
    check("bundle_items_quantity", sql`${table.quantity} between 1 and 99`),
    check("bundle_items_not_itself", sql`${table.bundleProductId} <> ${table.itemProductId}`),
  ],
);

/**
 * A Retailer Offer is one retailer's purchasable offer for a Product.
 * `source` + `externalId` identify the offer in the system that supplied it
 * (a Feed Source key and its source record id, or "manual") so repeated
 * imports update rather than duplicate.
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
    origin: offerOriginEnum("origin").notNull().default("feed"),
    source: text("source").notNull(),
    externalId: text("external_id").notNull(),
    priceMinor: integer("price_minor").notNull(),
    currency: text("currency").notNull().default("GBP"),
    stockStatus: stockStatusEnum("stock_status").notNull().default("unknown"),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }).notNull(),
    publicationState: publicationStateEnum("publication_state").notNull().default("draft"),
    retailerUrl: text("retailer_url"),
    purchaseConditions: text("purchase_conditions"),
    /**
     * Delivery per launch nation (see ./delivery.ts): nations the source says
     * the offer is delivered to, nations it says it isn't; any other nation is
     * unknown. Never inferred from missing data.
     */
    deliveryRegions: deliveryRegionEnum("delivery_regions").array().notNull().default(sql`'{}'::delivery_region[]`),
    nonDeliveryRegions: deliveryRegionEnum("non_delivery_regions")
      .array()
      .notNull()
      .default(sql`'{}'::delivery_region[]`),
    /** Known delivery cost in pence (0 = free) by nation, only for nations in `deliveryRegions`; absent = unknown. */
    deliveryCosts: jsonb("delivery_costs")
      .$type<Partial<Record<DeliveryRegion, number>>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    /** Delivery restrictions and limits as the source stated them. */
    deliveryRestrictions: text("delivery_restrictions"),
    /** Whether the price includes VAT, only as the source stated it. */
    vatBasis: vatBasisEnum("vat_basis").notNull().default("not_stated"),
    /** Who or where a manually entered offer came from. */
    sourceDetails: text("source_details"),
    expiresOn: date("expires_on", { mode: "string" }),
    recheckOn: date("recheck_on", { mode: "string" }),
    /** A "was" price; only stored together with its evidence (source and observation time). */
    comparisonPriceMinor: integer("comparison_price_minor"),
    comparisonPriceSource: text("comparison_price_source"),
    comparisonPriceObservedAt: timestamp("comparison_price_observed_at", { withTimezone: true }),
    /** Who supplied the comparison price: only an Editor's can be evidence for a saving (a feed's never is). */
    comparisonPriceOrigin: offerOriginEnum("comparison_price_origin"),
    /** Set when an editor doubts that this offer is for exactly this Product. */
    needsMatchReview: boolean("needs_match_review").notNull().default(false),
    matchReviewNote: text("match_review_note"),
    /** Set when an editor unpublishes the offer; imports never republish it. */
    editorUnpublished: boolean("editor_unpublished").notNull().default(false),
    /** Why an imported offer couldn't be published (empty when nothing holds it back). */
    publicationHoldReasons: text("publication_hold_reasons").array().notNull().default(sql`'{}'::text[]`),
    /** Network tracking link for an imported offer (the Affiliate Link target). */
    affiliateUrl: text("affiliate_url"),
    /** A Coupon Code shoppers can apply, with its terms as its source stated them (see ./promotions.ts). */
    coupon: jsonb("coupon").$type<CouponTerms>(),
    /** Retailer Cashback with its terms as its source stated them; never taken off the price. */
    cashback: jsonb("cashback").$type<CashbackTerms>(),
    /** The normalized source record an imported offer was last built from, with its provenance. */
    sourceRecord: jsonb("source_record").$type<Record<string, unknown>>(),
    sourceContentHash: text("source_content_hash"),
    /** When the Feed Source data was fetched that last confirmed this offer. */
    sourceFetchedAt: timestamp("source_fetched_at", { withTimezone: true }),
    /** First fetch time at which a full feed no longer contained this offer. */
    sourceMissingSince: timestamp("source_missing_since", { withTimezone: true }),
    /** Set when authoritative source evidence or corroborated shopper reports suppress this offer. */
    suppressedAt: timestamp("suppressed_at", { withTimezone: true }),
    suppressionReason: text("suppression_reason"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("retailer_offers_source_external_id_unique").on(table.source, table.externalId),
    index("retailer_offers_product_id_idx").on(table.productId),
    index("retailer_offers_retailer_id_idx").on(table.retailerId),
    // Discovery reads only published offers.
    index("retailer_offers_published_product_idx")
      .on(table.productId)
      .where(sql`${table.publicationState} = 'published'`),
    check("retailer_offers_price_minor_non_negative", sql`${table.priceMinor} >= 0`),
    check("retailer_offers_currency_gbp", sql`${table.currency} = 'GBP'`),
    check(
      "retailer_offers_delivery_regions_disjoint",
      sql`not (${table.deliveryRegions} && ${table.nonDeliveryRegions})`,
    ),
    check("retailer_offers_delivery_costs_object", sql`jsonb_typeof(${table.deliveryCosts}) = 'object'`),
    check(
      "retailer_offers_comparison_price_evidenced",
      sql`${table.comparisonPriceMinor} is null or (${table.comparisonPriceMinor} >= 0 and ${table.comparisonPriceSource} is not null and ${table.comparisonPriceObservedAt} is not null and ${table.comparisonPriceOrigin} is not null)`,
    ),
    check(
      "retailer_offers_coupon_has_code",
      sql`${table.coupon} is null or (jsonb_typeof(${table.coupon}) = 'object' and length(${table.coupon}->>'code') > 0)`,
    ),
    check(
      "retailer_offers_cashback_has_amount",
      sql`${table.cashback} is null or (jsonb_typeof(${table.cashback}) = 'object' and jsonb_typeof(${table.cashback}->'amount') = 'object')`,
    ),
    check(
      "retailer_offers_published_not_under_review",
      sql`not (${table.publicationState} = 'published' and ${table.needsMatchReview})`,
    ),
  ],
);

export const auditEntityTypes = ["product", "retailer_offer", "ingestion_source", "offer_report"] as const;
export type AuditEntityType = (typeof auditEntityTypes)[number];

/**
 * Append-only record of editorial and operational changes (including pausing
 * a Feed Source). A database trigger rejects UPDATE,
 * DELETE and TRUNCATE. The actor is snapshotted so entries outlive accounts.
 */
export const auditEntries = pgTable(
  "audit_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    actorId: text("actor_id").notNull(),
    actorName: text("actor_name").notNull(),
    entityType: text("entity_type", { enum: auditEntityTypes }).notNull(),
    entityId: uuid("entity_id").notNull(),
    action: text("action").notNull(),
    /** Changed fields as `{ field: { before, after } }`. */
    changes: jsonb("changes")
      .$type<Record<string, { before: unknown; after: unknown }>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
  },
  (table) => [index("audit_entries_entity_idx").on(table.entityType, table.entityId, table.occurredAt)],
);

/** Who observed a price: an Import Run of a Feed Source, or an Editor saving the offer. */
export const priceObservationSources = ["feed", "editor"] as const;
export type PriceObservationSource = (typeof priceObservationSources)[number];

export const priceObservationSourceEnum = pgEnum("price_observation_source", priceObservationSources);

/**
 * Price Observations of Retailer Offers. Consecutive feed observations of the
 * same price by the same Feed Source, no more than 24 hours apart, are
 * coalesced into one row (first and last observation, with the Import Run of
 * each); every Editor observation is its own row referencing its audit entry.
 * Database triggers only allow a row's latest observation to move forward and
 * reject deleting rows observed within the last 12 months.
 */
export const priceObservations = pgTable(
  "price_observations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    offerId: uuid("offer_id")
      .notNull()
      .references(() => retailerOffers.id, { onDelete: "restrict" }),
    priceMinor: integer("price_minor").notNull(),
    currency: text("currency").notNull(),
    firstObservedAt: timestamp("first_observed_at", { withTimezone: true }).notNull(),
    lastObservedAt: timestamp("last_observed_at", { withTimezone: true }).notNull(),
    observationCount: integer("observation_count").notNull().default(1),
    source: priceObservationSourceEnum("source").notNull(),
    /** Feed observations: the Feed Source key and the Import Runs (ingestion module) of the first and last observation. */
    feedSourceKey: text("feed_source_key"),
    firstImportRunId: uuid("first_import_run_id"),
    lastImportRunId: uuid("last_import_run_id"),
    /** Editor observations: the Editor and the audit entry of their save. */
    editorId: text("editor_id"),
    editorName: text("editor_name"),
    auditEntryId: uuid("audit_entry_id").references(() => auditEntries.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("price_observations_offer_idx").on(table.offerId, table.lastObservedAt),
    check("price_observations_price_non_negative", sql`${table.priceMinor} >= 0`),
    check("price_observations_currency_gbp", sql`${table.currency} = 'GBP'`),
    check(
      "price_observations_period",
      sql`${table.lastObservedAt} >= ${table.firstObservedAt} and ${table.observationCount} >= 1`,
    ),
    check(
      "price_observations_provenance",
      sql`(${table.source} = 'feed' and ${table.feedSourceKey} is not null and ${table.firstImportRunId} is not null and ${table.lastImportRunId} is not null)
        or (${table.source} = 'editor' and ${table.editorId} is not null and ${table.editorName} is not null and ${table.auditEntryId} is not null and ${table.observationCount} = 1)`,
    ),
  ],
);

export const reportReasons = ["wrong_price", "dead_link", "expired_offer", "misleading_terms"] as const;
export type ReportReason = (typeof reportReasons)[number];
export const reportReasonEnum = pgEnum("report_reason", reportReasons);

export const reportRisks = ["high", "standard"] as const;
export type ReportRisk = (typeof reportRisks)[number];
export const reportRiskEnum = pgEnum("report_risk", reportRisks);

export const reportStatuses = ["open", "resolved"] as const;
export type ReportStatus = (typeof reportStatuses)[number];
export const reportStatusEnum = pgEnum("report_status", reportStatuses);

export const reportResolutions = ["revalidated", "offer_unpublished", "invalid_report"] as const;
export type ReportResolution = (typeof reportResolutions)[number];
export const reportResolutionEnum = pgEnum("report_resolution", reportResolutions);

/**
 * Anonymous shopper reports about inaccurate Retailer Offers. No account,
 * cookie, IP address, user agent, or user identifier is stored. Open reports
 * immediately pause savings claims while checking; corroborated reports
 * suppress the offer pending editorial review.
 */
export const offerReports = pgTable(
  "offer_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    offerId: uuid("offer_id")
      .notNull()
      .references(() => retailerOffers.id, { onDelete: "restrict" }),
    retailerId: uuid("retailer_id")
      .notNull()
      .references(() => retailers.id, { onDelete: "restrict" }),
    reason: reportReasonEnum("reason").notNull(),
    details: text("details"),
    risk: reportRiskEnum("risk").notNull(),
    status: reportStatusEnum("status").notNull().default("open"),
    resolution: reportResolutionEnum("resolution"),
    resolutionNote: text("resolution_note"),
    dueBy: timestamp("due_by", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedById: text("resolved_by_id"),
    resolvedByName: text("resolved_by_name"),
  },
  (table) => [
    index("offer_reports_status_risk_idx").on(table.status, table.risk, table.dueBy),
    index("offer_reports_offer_status_idx").on(table.offerId, table.status),
    check(
      "offer_reports_resolution_consistency",
      sql`(${table.status} = 'open' and ${table.resolution} is null and ${table.resolvedAt} is null)
        or (${table.status} = 'resolved' and ${table.resolution} is not null and ${table.resolvedAt} is not null)`,
    ),
  ],
);
