import { sql } from "drizzle-orm";
import { check, date, index, integer, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const commissionStatuses = ["pending", "approved", "reversed"] as const;
export type CommissionStatus = (typeof commissionStatuses)[number];
export const commissionStatusEnum = pgEnum("commission_status", commissionStatuses);

/**
 * One import of an affiliate-network commission report for a Feed Source and
 * reporting period. Re-importing the same report is idempotent.
 */
export const commissionImportRuns = pgTable(
  "commission_import_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    feedSourceKey: text("feed_source_key").notNull(),
    periodStart: date("period_start", { mode: "string" }).notNull(),
    periodEnd: date("period_end", { mode: "string" }).notNull(),
    reportHash: text("report_hash").notNull(),
    importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
    importedById: text("imported_by_id").notNull(),
    importedByName: text("imported_by_name").notNull(),
    recordCount: integer("record_count").notNull().default(0),
    createdCount: integer("created_count").notNull().default(0),
    updatedCount: integer("updated_count").notNull().default(0),
    unchangedCount: integer("unchanged_count").notNull().default(0),
    rejectedCount: integer("rejected_count").notNull().default(0),
  },
  (table) => [
    index("commission_import_runs_source_idx").on(table.feedSourceKey, table.importedAt),
    check("commission_import_runs_period_order", sql`${table.periodEnd} >= ${table.periodStart}`),
  ],
);

/**
 * Affiliate Commissions reported by an affiliate network, keyed by
 * `(feed_source_key, network_transaction_id)` so duplicate report imports never
 * double-count. Holds no shopper-level identity (only optional opaque per-click
 * reference matched anonymously to an offer). Confirmed Affiliate Earnings are
 * strictly `approved_minor - reversed_minor`; pending amounts never count.
 */
export const affiliateCommissions = pgTable(
  "affiliate_commissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    feedSourceKey: text("feed_source_key").notNull(),
    networkTransactionId: text("network_transaction_id").notNull(),
    retailerId: uuid("retailer_id").notNull(),
    offerId: uuid("offer_id"),
    clickReference: text("click_reference"),
    status: commissionStatusEnum("status").notNull(),
    commissionMinor: integer("commission_minor").notNull(),
    /** Gross commission amount that reached network approval (0 while pending or cancelled before approval). */
    approvedMinor: integer("approved_minor").notNull().default(0),
    /** Portion of an approved commission later reversed by the network (0 when never approved or not reversed). */
    reversedMinor: integer("reversed_minor").notNull().default(0),
    currency: text("currency").notNull().default("GBP"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    periodStart: date("period_start", { mode: "string" }).notNull(),
    periodEnd: date("period_end", { mode: "string" }).notNull(),
    statusUpdatedAt: timestamp("status_updated_at", { withTimezone: true }).notNull(),
    lastImportRunId: uuid("last_import_run_id")
      .notNull()
      .references(() => commissionImportRuns.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("affiliate_commissions_source_tx_unique").on(table.feedSourceKey, table.networkTransactionId),
    index("affiliate_commissions_period_idx").on(table.occurredAt, table.status),
    index("affiliate_commissions_retailer_idx").on(table.retailerId, table.feedSourceKey),
    check("affiliate_commissions_currency_gbp", sql`${table.currency} = 'GBP'`),
    check(
      "affiliate_commissions_non_negative",
      sql`${table.commissionMinor} >= 0 and ${table.approvedMinor} >= 0 and ${table.reversedMinor} >= 0 and ${table.reversedMinor} <= ${table.approvedMinor}`,
    ),
    check("affiliate_commissions_period_order", sql`${table.periodEnd} >= ${table.periodStart}`),
  ],
);
