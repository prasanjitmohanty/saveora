// What a Retailer Offer's click-through needs: its links, its retailer's
// approved domains, where it came from, and whether shoppers may see it now.
// Choosing and validating the link is the clicks module's job.
import { eq, inArray } from "drizzle-orm";
import { getDb } from "@/db/client";
import { londonDate } from "@/lib/london-time";
import { products, retailerOffers, retailers, type OfferOrigin } from "./schema";

/**
 * `visible`: published and unexpired, as on public pages. `withdrawn`: it was
 * published but is now unpublished or expired. `draft`: never shown.
 */
export type OfferVisibility = "visible" | "withdrawn" | "draft";

export type OfferLinkTarget = {
  offerId: string;
  productSlug: string;
  retailer: { id: string; slug: string; name: string; approvedDomains: string[] };
  origin: OfferOrigin;
  /** The Feed Source key of an imported offer; "manual" (or another non-feed source) otherwise. */
  source: string;
  /** The retailer's product page (the Direct Retailer Link). */
  retailerUrl: string | null;
  /** The network tracking link of an imported offer (the Affiliate Link). */
  affiliateUrl: string | null;
  visibility: OfferVisibility;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Link targets of the given Retailer Offers at `now`, keyed by offer id; unknown or malformed ids are absent. */
export async function getOfferLinkTargets(
  offerIds: readonly string[],
  options: { now?: Date } = {},
): Promise<Map<string, OfferLinkTarget>> {
  const ids = [...new Set(offerIds.filter((id) => UUID_PATTERN.test(id)).map((id) => id.toLowerCase()))];
  if (!ids.length) return new Map();
  const today = londonDate(options.now ?? new Date());
  const rows = await getDb()
    .select({
      offerId: retailerOffers.id,
      productSlug: products.slug,
      retailerId: retailers.id,
      retailerSlug: retailers.slug,
      retailerName: retailers.name,
      approvedDomains: retailers.approvedDomains,
      origin: retailerOffers.origin,
      source: retailerOffers.source,
      retailerUrl: retailerOffers.retailerUrl,
      affiliateUrl: retailerOffers.affiliateUrl,
      publicationState: retailerOffers.publicationState,
      expiresOn: retailerOffers.expiresOn,
      suppressedAt: retailerOffers.suppressedAt,
    })
    .from(retailerOffers)
    .innerJoin(retailers, eq(retailers.id, retailerOffers.retailerId))
    .innerJoin(products, eq(products.id, retailerOffers.productId))
    .where(inArray(retailerOffers.id, ids));
  return new Map(
    rows.map((row): [string, OfferLinkTarget] => [
      row.offerId,
      {
        offerId: row.offerId,
        productSlug: row.productSlug,
        retailer: {
          id: row.retailerId,
          slug: row.retailerSlug,
          name: row.retailerName,
          approvedDomains: row.approvedDomains,
        },
        origin: row.origin,
        source: row.source,
        retailerUrl: row.retailerUrl,
        affiliateUrl: row.affiliateUrl,
        visibility:
          row.publicationState === "draft"
            ? "draft"
            : row.publicationState === "published" &&
                row.suppressedAt === null &&
                (row.expiresOn === null || row.expiresOn >= today)
              ? "visible"
              : "withdrawn",
      },
    ]),
  );
}
