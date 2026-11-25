// Click-through: validating a Retailer Offer's link when a shopper follows it,
// recording an anonymous Outbound Click, and reading clicks back.
import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { getOfferLinkTargets, type OfferLinkTarget } from "@/modules/catalog";
import { getAffiliateProgram, type AffiliateProgram } from "@/modules/ingestion";
import { chooseOfferLink, destinationFor, type OfferLink, type UnavailableReason } from "./links";
import { outboundClicks, type LinkKind } from "./schema";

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
