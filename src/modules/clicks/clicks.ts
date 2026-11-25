// Click-through: validating a Retailer Offer's link when a shopper follows it,
// recording an anonymous Outbound Click, and reading clicks back.
import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, inArray, lte, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db/client";
import { londonLocalToInstant } from "@/lib/london-time";
import { getOfferLinkTargets, type OfferLinkTarget } from "@/modules/catalog";
import { getAffiliateProgram, type AffiliateProgram } from "@/modules/ingestion";
import { chooseOfferLink, destinationFor, type OfferLink, type UnavailableReason } from "./links";
import { outboundClickDailyCounts, outboundClicks, type LinkKind } from "./schema";

/** The first-party click-through path for a Retailer Offer. */
export function clickThroughPath(offerId: string): string {
  return `/go/${offerId}`;
}

/** How a public page presents an offer's retailer action. */
export type OfferLinkView =
  | { available: true; kind: LinkKind; href: string }
  | { available: false; reason: UnavailableReason };

async function chooseLinks(targets: OfferLinkTarget[]): Promise<Map<string, OfferLink>> {
  const programs = new Map<string, AffiliateProgram | null>();
  for (const source of new Set(targets.filter((target) => target.origin === "feed").map((target) => target.source))) {
    programs.set(source, await getAffiliateProgram(source));
  }
  return new Map(
    targets.map((target) => [target.offerId, chooseOfferLink(target, programs.get(target.source) ?? null)]),
  );
}

/**
 * The retailer action for each shopper-visible offer, validated exactly as the
 * click-through redirect validates it. Offers that aren't shopper-visible are absent.
 */
export async function listOfferLinks(
  offerIds: readonly string[],
  options: { now?: Date } = {},
): Promise<Map<string, OfferLinkView>> {
  const targets = [...(await getOfferLinkTargets(offerIds, options)).values()].filter(
    (target) => target.visibility === "visible",
  );
  const links = await chooseLinks(targets);
  return new Map(
    [...links].map(([offerId, link]): [string, OfferLinkView] => [
      offerId,
      link.kind === "unavailable"
        ? { available: false, reason: link.reason }
        : { available: true, kind: link.kind, href: clickThroughPath(offerId) },
    ]),
  );
}

export type ClickThrough =
  /** Forward to `location`; `recorded` says whether an Outbound Click was stored. */
  | { outcome: "redirect"; location: string; linkKind: LinkKind; recorded: boolean }
  /** No such shopper-facing offer. */
  | { outcome: "not_found" }
  /** The offer was unpublished or has expired. */
  | { outcome: "withdrawn"; productSlug: string; retailerName: string }
  /** The offer is shown, but has no link that passes validation. */
  | { outcome: "unavailable"; productSlug: string; retailerName: string; reason: UnavailableReason };

export type FollowOptions = {
  /** False for requests that aren't a shopper's click (HEAD, prefetch): validate, but record nothing. */
  record: boolean;
  now?: Date;
};

/**
 * Follows a Retailer Offer's link: checks the offer is currently shown and its
 * link is valid (see `chooseOfferLink`), then records an Outbound Click with a
 * fresh random click reference, added to an Affiliate Link's click reference
 * parameter. A failure to record is logged and never stops a validated redirect.
 */
export async function followOfferLink(offerId: string, options: FollowOptions): Promise<ClickThrough> {
  const now = options.now ?? new Date();
  const target = (await getOfferLinkTargets([offerId], { now })).get(offerId.toLowerCase());
  if (!target || target.visibility === "draft") return { outcome: "not_found" };
  const context = { productSlug: target.productSlug, retailerName: target.retailer.name };
  if (target.visibility === "withdrawn") return { outcome: "withdrawn", ...context };
  const link = (await chooseLinks([target])).get(target.offerId)!;
  if (link.kind === "unavailable") return { outcome: "unavailable", ...context, reason: link.reason };

  if (!options.record) return { outcome: "redirect", location: destinationFor(link, null), linkKind: link.kind, recorded: false };
  const clickReference = link.kind === "affiliate" ? randomUUID().replaceAll("-", "") : null;
  let recorded = true;
  try {
    await getDb()
      .insert(outboundClicks)
      .values({
        offerId: target.offerId,
        retailerId: target.retailer.id,
        feedSourceKey: link.kind === "affiliate" ? link.feedSourceKey : null,
        linkKind: link.kind,
        clickedAt: now,
        clickReference,
      });
  } catch (error) {
    recorded = false;
    console.error(`Couldn’t record an Outbound Click for offer ${target.offerId}`, error);
  }
  return {
    outcome: "redirect",
    location: destinationFor(link, recorded ? clickReference : null),
    linkKind: link.kind,
    recorded,
  };
}

/** A raw Outbound Click, exactly as stored: nothing about the shopper. */
export type OutboundClick = {
  offerId: string;
  retailerId: string;
  /** The Feed Source whose affiliate program an Affiliate Click went through; null for direct clicks. */
  feedSourceKey: string | null;
  linkKind: LinkKind;
  clickedAt: Date;
  /** The random reference passed to the network (Affiliate Clicks only). */
  clickReference: string | null;
};

/** Raw Outbound Clicks of an offer still within the retention period, oldest first. */
export async function listOutboundClicks(filter: { offerId: string }): Promise<OutboundClick[]> {
  return getDb()
    .select({
      offerId: outboundClicks.offerId,
      retailerId: outboundClicks.retailerId,
      feedSourceKey: outboundClicks.feedSourceKey,
      linkKind: outboundClicks.linkKind,
      clickedAt: outboundClicks.clickedAt,
      clickReference: outboundClicks.clickReference,
    })
    .from(outboundClicks)
    .where(eq(outboundClicks.offerId, filter.offerId))
    .orderBy(asc(outboundClicks.clickedAt));
}

/**
 * Whether a request is a browser prefetch or prerender rather than a shopper's
 * click (`Sec-Purpose: prefetch`/`prerender`, or the older `Purpose`,
 * `X-Purpose` and `X-Moz` headers). These are never recorded as clicks.
 */
export function isSpeculativeRequest(headers: Headers): boolean {
  const purpose = [headers.get("sec-purpose"), headers.get("purpose"), headers.get("x-purpose"), headers.get("x-moz")]
    .filter(Boolean)
    .join(";")
    .toLowerCase();
  return /\b(prefetch|prerender|preview)\b/.test(purpose);
}

export type ClickReferenceMatch = {
  clickReference: string;
  offerId: string;
  retailerId: string;
  feedSourceKey: string | null;
};

/**
 * Resolves opaque per-click references back to their anonymous offer/retailer
 * metadata while raw rows remain within the 90-day window.
 */
export async function lookupClickReferences(
  references: readonly string[],
): Promise<Map<string, ClickReferenceMatch>> {
  const unique = [...new Set(references.map((value) => value.trim()).filter(Boolean))];
  if (!unique.length) return new Map();
  const rows = await getDb()
    .select({
      clickReference: outboundClicks.clickReference,
      offerId: outboundClicks.offerId,
      retailerId: outboundClicks.retailerId,
      feedSourceKey: outboundClicks.feedSourceKey,
    })
    .from(outboundClicks)
    .where(inArray(outboundClicks.clickReference, unique));
  return new Map(
    rows
      .filter((row): row is typeof row & { clickReference: string } => row.clickReference !== null)
      .map((row) => [row.clickReference, row]),
  );
}

export type OutboundClickBreakdown = {
  retailerId: string;
  feedSourceKey: string | null;
  affiliateClicks: number;
  directClicks: number;
  totalClicks: number;
};

export type OutboundClickSummary = {
  affiliateClicks: number;
  directClicks: number;
  totalClicks: number;
  byRetailerAndSource: OutboundClickBreakdown[];
};

/**
 * Aggregates qualified outbound clicks across both raw `outbound_clicks` and
 * rolled-up `outbound_click_daily_counts` for an optional London calendar date
 * range (`YYYY-MM-DD`, inclusive). Because raw rows and rolled-up days are
 * disjoint, every click is counted exactly once.
 */
export async function summariseOutboundClicks(
  options: { periodStart?: string; periodEnd?: string } = {},
): Promise<OutboundClickSummary> {
  const rawConditions: SQL[] = [];
  const dailyConditions: SQL[] = [];
  if (options.periodStart) {
    const startInstant = londonLocalToInstant(`${options.periodStart}T00:00`);
    if (startInstant) rawConditions.push(gte(outboundClicks.clickedAt, startInstant));
    dailyConditions.push(gte(outboundClickDailyCounts.day, options.periodStart));
  }
  if (options.periodEnd) {
    // Inclusive end date: strictly before next London midnight (approx +24h; exact via next calendar day).
    const [y, m, d] = options.periodEnd.split("-").map(Number);
    const nextDay = new Date(Date.UTC(y!, m! - 1, d! + 1)).toISOString().slice(0, 10);
    const endExclusive = londonLocalToInstant(`${nextDay}T00:00`);
    if (endExclusive) rawConditions.push(sql`${outboundClicks.clickedAt} < ${endExclusive}`);
    dailyConditions.push(lte(outboundClickDailyCounts.day, options.periodEnd));
  }

  const db = getDb();
  const [rawRows, dailyRows] = await Promise.all([
    db
      .select({
        retailerId: outboundClicks.retailerId,
        feedSourceKey: outboundClicks.feedSourceKey,
        linkKind: outboundClicks.linkKind,
        clicks: sql<number>`count(*)::int`.mapWith(Number),
      })
      .from(outboundClicks)
      .where(rawConditions.length ? and(...rawConditions) : undefined)
      .groupBy(outboundClicks.retailerId, outboundClicks.feedSourceKey, outboundClicks.linkKind),
    db
      .select({
        retailerId: outboundClickDailyCounts.retailerId,
        feedSourceKey: outboundClickDailyCounts.feedSourceKey,
        linkKind: outboundClickDailyCounts.linkKind,
        clicks: sql<number>`coalesce(sum(${outboundClickDailyCounts.clicks}), 0)::int`.mapWith(Number),
      })
      .from(outboundClickDailyCounts)
      .where(dailyConditions.length ? and(...dailyConditions) : undefined)
      .groupBy(outboundClickDailyCounts.retailerId, outboundClickDailyCounts.feedSourceKey, outboundClickDailyCounts.linkKind),
  ]);

  let affiliateClicks = 0;
  let directClicks = 0;
  const buckets = new Map<string, OutboundClickBreakdown>();
  for (const row of [...rawRows, ...dailyRows]) {
    if (row.linkKind === "affiliate") affiliateClicks += row.clicks;
    else directClicks += row.clicks;
    const key = `${row.retailerId}::${row.feedSourceKey ?? ""}`;
    const bucket = buckets.get(key) ?? {
      retailerId: row.retailerId,
      feedSourceKey: row.feedSourceKey,
      affiliateClicks: 0,
      directClicks: 0,
      totalClicks: 0,
    };
    if (row.linkKind === "affiliate") bucket.affiliateClicks += row.clicks;
    else bucket.directClicks += row.clicks;
    bucket.totalClicks += row.clicks;
    buckets.set(key, bucket);
  }
  return {
    affiliateClicks,
    directClicks,
    totalClicks: affiliateClicks + directClicks,
    byRetailerAndSource: [...buckets.values()],
  };
}
