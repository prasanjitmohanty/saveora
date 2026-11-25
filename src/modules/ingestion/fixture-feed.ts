// The fixture file adapter: reads a deterministic JSON feed from disk. It
// stands in for an affiliate network in development, seeding and tests, and
// is the only adapter until a network is approved (see ./adapter.ts).
//
// Format (`saveora-fixture-feed/v1`), loosely modelled on network product feeds:
//   { "format": "saveora-fixture-feed/v1", "network": "fixture", "feed_id": "pilot",
//     "records": [{ "id", "advertiser_id", "item_group_id", "gtin", "mpn", "brand",
//       "title", "description", "image_url", "link", "tracking_link", "size", "colour",
//       "condition", "category", "price", "was_price", "currency", "availability",
//       "stock_quantity", "delivery_cost", "delivery_regions", "promotion",
//       "expires_at", "last_updated", "voucher_code", "voucher_discount",
//       "voucher_minimum_spend", "voucher_eligibility", "voucher_stackable",
//       "voucher_terms", "voucher_expires_at", "cashback", "cashback_eligibility",
//       "cashback_redemption", "cashback_expires_at",
//       "bundle_items": [{ "gtin", "mpn", "brand", "title", "quantity" }] }] }
// Values are text or numbers; `delivery_regions` is a list or comma-separated text;
// `bundle_items` lists what a Bundle includes (each item by GTIN, or brand and MPN).
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { FeedError, type FeedEntry, type FetchedFeed, type SourceAdapter } from "./adapter";
import type { SourceRecordFields } from "./source-record";

export const FIXTURE_FEED_FORMAT = "saveora-fixture-feed/v1";

const fieldNames = {
  id: "merchantProductId",
  advertiser_id: "advertiserId",
  item_group_id: "variantGroupId",
  gtin: "gtin",
  mpn: "mpn",
  brand: "brand",
  title: "title",
  description: "description",
  image_url: "imageUrl",
  link: "landingUrl",
  tracking_link: "trackingUrl",
  size: "size",
  colour: "colour",
  condition: "condition",
  category: "partnerCategory",
  price: "currentPrice",
  was_price: "wasPrice",
  currency: "currency",
  availability: "availability",
  stock_quantity: "stockQuantity",
  delivery_cost: "deliveryCost",
  promotion: "promotionText",
  expires_at: "offerExpiresAt",
  last_updated: "sourceLastUpdatedAt",
  voucher_code: "voucherCode",
  voucher_discount: "voucherDiscount",
  voucher_minimum_spend: "voucherMinimumSpend",
  voucher_eligibility: "voucherEligibility",
  voucher_stackable: "voucherStackable",
  voucher_terms: "voucherTerms",
  voucher_expires_at: "voucherExpiresAt",
  cashback: "cashbackAmount",
  cashback_eligibility: "cashbackEligibility",
  cashback_redemption: "cashbackRedemption",
  cashback_expires_at: "cashbackExpiresAt",
} as const satisfies Record<string, Exclude<keyof SourceRecordFields, "deliveryRegions" | "bundleItems">>;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function scalar(value: unknown): string | undefined | null {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function readEntry(raw: unknown, position: number): FeedEntry {
  if (!isObject(raw)) return { position, problems: ["Record is not an object"] };
  const problems: string[] = [];
  const fields: SourceRecordFields = {};
  for (const [name, field] of Object.entries(fieldNames)) {
    const value = scalar(raw[name]);
    if (value === null) problems.push(`Field “${name}” must be text or a number`);
    else fields[field] = value;
  }
  const regions = raw.delivery_regions;
  if (Array.isArray(regions) && regions.every((region) => typeof region === "string")) {
    fields.deliveryRegions = regions;
  } else if (typeof regions === "string") {
    fields.deliveryRegions = regions.split(",");
  } else if (regions !== undefined && regions !== null) {
    problems.push("Field “delivery_regions” must be a list of regions or comma-separated text");
  }
  fields.deliveryRegions = fields.deliveryRegions?.map((region) => region.trim()).filter(Boolean);

  const bundle = raw.bundle_items;
  if (Array.isArray(bundle)) {
    fields.bundleItems = [];
    for (const item of bundle) {
      const values = isObject(item)
        ? (["gtin", "mpn", "brand", "title", "quantity"] as const).map((name) => [name, scalar(item[name])] as const)
        : null;
      if (!values || values.some(([, value]) => value === null)) {
        problems.push("Field “bundle_items” must list objects with text or number values");
        break;
      }
      fields.bundleItems.push(Object.fromEntries(values.filter(([, value]) => value !== undefined)));
    }
  } else if (bundle !== undefined && bundle !== null) {
    problems.push("Field “bundle_items” must be a list");
  }

  if (problems.length) {
    const id = scalar(raw.id);
    const advertiser = scalar(raw.advertiser_id);
    const recordId = id ? (advertiser ? `${advertiser}:${id}` : id) : undefined;
    return { position, ...(recordId ? { recordId } : {}), problems };
  }
  return { position, fields };
}

/** Parses fixture feed content. Throws `FeedError` if the feed as a whole is unusable. */
export function parseFixtureFeed(content: string): Pick<FetchedFeed, "network" | "feedId" | "entries"> {
  let feed: unknown;
  try {
    feed = JSON.parse(content);
  } catch {
    throw new FeedError("The feed is not valid JSON");
  }
  if (!isObject(feed)) throw new FeedError("The feed is not a JSON object");
  if (feed.format !== FIXTURE_FEED_FORMAT) throw new FeedError(`The feed format is not ${FIXTURE_FEED_FORMAT}`);
  const network = typeof feed.network === "string" ? feed.network.trim() : "";
  if (!network) throw new FeedError("The feed has no network");
  const feedId = typeof feed.feed_id === "string" ? feed.feed_id.trim() : "";
  if (!feedId) throw new FeedError("The feed has no feed_id");
  if (!Array.isArray(feed.records)) throw new FeedError("The feed’s records are not a list");
  return { network, feedId, entries: feed.records.map((raw, index) => readEntry(raw, index + 1)) };
}

/** A source adapter reading a fixture feed file, relative to the working directory. */
export function fixtureFileAdapter(options: { path: string }): SourceAdapter {
  return {
    async fetch() {
      const location = options.path;
      let content: Buffer;
      try {
        content = await readFile(path.resolve(/* turbopackIgnore: true */ process.cwd(), location));
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        throw new FeedError(code === "ENOENT" ? "The feed file does not exist" : "The feed file could not be read");
      }
      const fetchedAt = new Date();
      const contentHash = createHash("sha256").update(content).digest("hex");
      return { ...parseFixtureFeed(content.toString("utf8")), location, fetchedAt, contentHash };
    },
  };
}
