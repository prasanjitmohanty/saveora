// Retention of raw Outbound Clicks: keep raw rows for 90 days, then roll whole
// London days into `outbound_click_daily_counts` and delete the raw rows in
// the same statement so totals are neither lost nor double-counted.
import { asc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { londonDate, londonLocalToInstant } from "@/lib/london-time";
import { outboundClickDailyCounts, outboundClicks, type LinkKind } from "./schema";

/** Raw Outbound Clicks are kept this many days; afterwards only daily counts remain. */
export const RAW_CLICK_RETENTION_DAYS = 90;

/**
 * The London midnight before which whole days of raw Outbound Clicks are past
 * the retention period. Every instant strictly before `cutoffBefore` falls on
 * a London calendar day earlier than `cutoffDay`, so rolling up `clicked_at <
 * cutoffBefore` always processes whole London days and never splits a day.
 */
export function rawClickRetentionCutoff(now: Date): { cutoffDay: string; cutoffBefore: Date } {
  const [year, month, day] = londonDate(now).split("-").map(Number);
  const shifted = new Date(Date.UTC(year!, month! - 1, day! - RAW_CLICK_RETENTION_DAYS));
  const cutoffDay = shifted.toISOString().slice(0, 10);
  const cutoffBefore = londonLocalToInstant(`${cutoffDay}T00:00`)!;
  return { cutoffDay, cutoffBefore };
}

/** An aggregated daily click count remaining after raw Outbound Clicks are purged. */
export type DailyClickCount = {
  /** London calendar date (`YYYY-MM-DD`). */
  day: string;
  offerId: string;
  retailerId: string;
  /** The Feed Source for Affiliate Clicks, or null for Direct Retailer Link clicks. */
  feedSourceKey: string | null;
  linkKind: LinkKind;
  clicks: number;
};

export type ClickRollupResult = {
  /** Whole London days strictly before this date were rolled up. */
  cutoffDay: string;
  cutoffBefore: Date;
  rolledUpClicks: number;
  updatedBuckets: number;
};

/**
 * Rolls up every raw Outbound Click strictly older than the 90-day whole-day
 * cutoff into `outbound_click_daily_counts` and deletes those raw rows in one
 * atomic statement. Safe to run repeatedly.
 */
export async function rollupExpiredClicks(options: { now?: Date } = {}): Promise<ClickRollupResult> {
  const { cutoffDay, cutoffBefore } = rawClickRetentionCutoff(options.now ?? new Date());
  const result = await getDb().execute<{ rolled_up_clicks: number; updated_buckets: number }>(sql`
    WITH deleted AS (
      DELETE FROM ${outboundClicks}
      WHERE ${outboundClicks.clickedAt} < ${cutoffBefore}
      RETURNING
        (${outboundClicks.clickedAt} AT TIME ZONE 'Europe/London')::date AS day,
        ${outboundClicks.offerId} AS offer_id,
        ${outboundClicks.retailerId} AS retailer_id,
        ${outboundClicks.feedSourceKey} AS feed_source_key,
        ${outboundClicks.linkKind} AS link_kind
    ),
    aggregated AS (
      SELECT
        day,
        offer_id,
        retailer_id,
        feed_source_key,
        link_kind,
        COUNT(*)::int AS clicks
      FROM deleted
      GROUP BY day, offer_id, retailer_id, feed_source_key, link_kind
    ),
    upserted AS (
      INSERT INTO ${outboundClickDailyCounts} (day, offer_id, retailer_id, feed_source_key, link_kind, clicks)
      SELECT day, offer_id, retailer_id, feed_source_key, link_kind, clicks
      FROM aggregated
      ON CONFLICT ON CONSTRAINT outbound_click_daily_counts_key
      DO UPDATE SET clicks = ${outboundClickDailyCounts.clicks} + EXCLUDED.clicks
      RETURNING clicks
    )
    SELECT
      COALESCE(SUM(clicks), 0)::int AS rolled_up_clicks,
      COUNT(*)::int AS updated_buckets
    FROM upserted
  `);
  const row = result.rows[0];
  return {
    cutoffDay,
    cutoffBefore,
    rolledUpClicks: Number(row?.rolled_up_clicks ?? 0),
    updatedBuckets: Number(row?.updated_buckets ?? 0),
  };
}

/** Aggregated daily click counts of an offer, oldest day first. */
export async function listDailyClickCounts(filter: { offerId: string }): Promise<DailyClickCount[]> {
  return getDb()
    .select({
      day: outboundClickDailyCounts.day,
      offerId: outboundClickDailyCounts.offerId,
      retailerId: outboundClickDailyCounts.retailerId,
      feedSourceKey: outboundClickDailyCounts.feedSourceKey,
      linkKind: outboundClickDailyCounts.linkKind,
      clicks: outboundClickDailyCounts.clicks,
    })
    .from(outboundClickDailyCounts)
    .where(eq(outboundClickDailyCounts.offerId, filter.offerId))
    .orderBy(asc(outboundClickDailyCounts.day), asc(outboundClickDailyCounts.linkKind), asc(outboundClickDailyCounts.feedSourceKey));
}
