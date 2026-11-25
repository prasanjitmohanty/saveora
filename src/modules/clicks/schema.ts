import { sql } from "drizzle-orm";
import { check, date, index, integer, pgEnum, pgTable, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";

/** Whether a click followed an Affiliate Link or a Direct Retailer Link. */
export const linkKinds = ["affiliate", "direct"] as const;
export type LinkKind = (typeof linkKinds)[number];

export const linkKindEnum = pgEnum("link_kind", linkKinds);

/**
 * Raw Outbound Clicks (an Affiliate Click when `link_kind` is affiliate): one
 * row per click-through redirect, holding only the Retailer Offer, its
 * retailer, the Feed Source whose affiliate program the link belongs to, the
 * link kind and the time. Never add anything about the shopper (IP address,
 * user agent, referrer, cookies or any identifier). `click_reference` is a
 * random value generated per click and passed to the network's click
 * reference parameter, for commission reconciliation. Rows older than the
 * retention period are rolled up into `outbound_click_daily_counts` and deleted.
 * Ids are those of catalog rows; no foreign keys, so counts outlive the rows.
 */
export const outboundClicks = pgTable(
  "outbound_clicks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    offerId: uuid("offer_id").notNull(),
    retailerId: uuid("retailer_id").notNull(),
    feedSourceKey: text("feed_source_key"),
    linkKind: linkKindEnum("link_kind").notNull(),
    clickedAt: timestamp("clicked_at", { withTimezone: true }).notNull(),
    clickReference: text("click_reference"),
  },
  (table) => [
    index("outbound_clicks_clicked_at_idx").on(table.clickedAt),
    index("outbound_clicks_offer_idx").on(table.offerId, table.clickedAt),
    uniqueIndex("outbound_clicks_click_reference_unique")
      .on(table.clickReference)
      .where(sql`${table.clickReference} is not null`),
    check(
      "outbound_clicks_affiliate_program",
      sql`(${table.linkKind} = 'affiliate') = (${table.feedSourceKey} is not null)`,
    ),
    check(
      "outbound_clicks_reference_only_for_affiliate",
      sql`${table.clickReference} is null or ${table.linkKind} = 'affiliate'`,
    ),
  ],
);

/**
 * Daily counts of Outbound Clicks rolled up from raw rows past the retention
 * period, by London day, offer, retailer, Feed Source and link kind. Only
 * whole days are rolled up, and raw rows are deleted in the same statement,
 * so raw rows plus these counts always give each total exactly once.
 */
export const outboundClickDailyCounts = pgTable(
  "outbound_click_daily_counts",
  {
    day: date("day", { mode: "string" }).notNull(),
    offerId: uuid("offer_id").notNull(),
    retailerId: uuid("retailer_id").notNull(),
    feedSourceKey: text("feed_source_key"),
    linkKind: linkKindEnum("link_kind").notNull(),
    clicks: integer("clicks").notNull(),
  },
  (table) => [
    unique("outbound_click_daily_counts_key")
      .on(table.day, table.offerId, table.retailerId, table.feedSourceKey, table.linkKind)
      .nullsNotDistinct(),
    index("outbound_click_daily_counts_offer_idx").on(table.offerId, table.day),
    check("outbound_click_daily_counts_positive", sql`${table.clicks} > 0`),
  ],
);
