// Pure rules choosing which link a Retailer Offer's click-through follows.
import { checkRetailerUrl, type OfferLinkTarget } from "@/modules/catalog";
import type { AffiliateProgram } from "@/modules/ingestion";
import type { LinkKind } from "./schema";

/** Why an offer has no link to follow: none supplied, or not an https URL on the retailer's approved domains. */
export type UnavailableReason = "missing" | "unapproved";

export type OfferLink =
  | { kind: Extract<LinkKind, "affiliate">; url: string; feedSourceKey: string; clickReferenceParameter: string | null }
  | { kind: Extract<LinkKind, "direct">; url: string }
  | { kind: "unavailable"; reason: UnavailableReason };

export type LinkCandidate = Pick<OfferLinkTarget, "retailer" | "origin" | "source" | "retailerUrl" | "affiliateUrl">;

/**
 * The link a click-through follows. The offer's retailer product URL must be
 * an https URL on one of its retailer's approved domains; otherwise nothing is
 * followed. The Affiliate Link is used instead only when the offer was
 * imported by `program`'s Feed Source, that source covers the offer's
 * retailer, and the link is an https URL on one of the source's approved
 * tracking domains. Any other offer gets its Direct Retailer Link.
 */
export function chooseOfferLink(offer: LinkCandidate, program: AffiliateProgram | null): OfferLink {
  const retailerUrl = offer.retailerUrl?.trim();
  if (!retailerUrl) return { kind: "unavailable", reason: "missing" };
  if (checkRetailerUrl(retailerUrl, offer.retailer.approvedDomains) !== "ok") {
    return { kind: "unavailable", reason: "unapproved" };
  }
  const affiliateUrl = offer.affiliateUrl?.trim();
  if (
    affiliateUrl &&
    offer.origin === "feed" &&
    program?.sourceKey === offer.source &&
    program.retailerSlugs.includes(offer.retailer.slug) &&
    checkRetailerUrl(affiliateUrl, program.trackingDomains) === "ok"
  ) {
    return {
      kind: "affiliate",
      url: new URL(affiliateUrl).toString(),
      feedSourceKey: program.sourceKey,
      clickReferenceParameter: program.clickReferenceParameter,
    };
  }
  return { kind: "direct", url: new URL(retailerUrl).toString() };
}

/** The destination of a followed link, with the click's reference in the network's parameter when it has one. */
export function destinationFor(link: Exclude<OfferLink, { kind: "unavailable" }>, clickReference: string | null): string {
  if (link.kind !== "affiliate" || !link.clickReferenceParameter || !clickReference) return link.url;
  const url = new URL(link.url);
  url.searchParams.set(link.clickReferenceParameter, clickReference);
  return url.toString();
}
