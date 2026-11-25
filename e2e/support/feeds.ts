import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { runFeedSource } from "@/modules/ingestion";
import { uniqueGtin } from "./console";

/** One record in a `saveora-fixture-feed/v1` feed (see src/modules/ingestion/fixture-feed.ts). */
export type FeedRecord = {
  id: string;
  advertiser_id: string;
  title: string;
  brand: string;
  gtin?: string | null;
  mpn?: string | null;
  link?: string | null;
  tracking_link?: string | null;
  colour?: string | null;
  size?: string | null;
  condition?: string | null;
  category?: string | null;
  price?: string | number | null;
  was_price?: string | null;
  currency?: string | null;
  availability?: string | null;
  delivery_regions?: string[] | string | null;
  delivery_excluded_regions?: string[] | string | null;
  delivery_cost?: string | null;
  delivery_costs?: Record<string, string> | null;
  delivery_restrictions?: string | null;
  vat_basis?: string | null;
  promotion?: string | null;
  expires_at?: string | null;
  last_updated?: string | null;
  voucher_code?: string | null;
  voucher_discount?: string | null;
  voucher_minimum_spend?: string | null;
  voucher_eligibility?: string | null;
  voucher_stackable?: string | null;
  voucher_terms?: string | null;
  voucher_expires_at?: string | null;
  cashback?: string | null;
  cashback_eligibility?: string | null;
  cashback_redemption?: string | null;
  cashback_expires_at?: string | null;
  bundle_items?: { gtin?: string; mpn?: string; brand?: string; title?: string; quantity?: number }[] | null;
};

/**
 * A valid, unique record from Northgate Electricals (advertiser 2001 in
 * e2e/fixtures/ingestion-sources.json), so parallel tests never collide.
 */
export function feedRecord(overrides: Partial<FeedRecord> = {}): FeedRecord {
  const suffix = randomUUID().slice(0, 8);
  return {
    id: `NG-${suffix}`,
    advertiser_id: "2001",
    title: `Ridge Insulated Jacket ${suffix}`,
    brand: "Fjell",
    gtin: uniqueGtin(),
    mpn: `RIJ-${suffix}`,
    link: `https://www.northgate-electricals.example/p/ridge-jacket-${suffix}`,
    tracking_link: `https://track.fixture-network.example/c?id=NG-${suffix}`,
    colour: "Slate",
    condition: "new",
    category: "Outdoor > Jackets",
    price: "89.50",
    currency: "GBP",
    availability: "in_stock",
    delivery_regions: ["england", "wales"],
    ...overrides,
  };
}

/** The same Product offered by Harbour Home (advertiser 2002). */
export function harbourHomeRecord(product: FeedRecord, overrides: Partial<FeedRecord> = {}): FeedRecord {
  const suffix = randomUUID().slice(0, 8);
  return {
    ...product,
    id: `HH-${suffix}`,
    advertiser_id: "2002",
    link: `https://harbourhome.example/products/${suffix}`,
    tracking_link: `https://track.fixture-network.example/c?id=HH-${suffix}`,
    ...overrides,
  };
}

function feedPath(sourceKey: string): string {
  return path.join(process.cwd(), "e2e/.feeds", `${sourceKey}.json`);
}

/** Writes the feed file a fixture Feed Source in e2e/fixtures/ingestion-sources.json reads. */
export async function writeFeed(sourceKey: string, records: unknown[]): Promise<void> {
  await writeRawFeed(
    sourceKey,
    JSON.stringify({ format: "saveora-fixture-feed/v1", network: "fixture", feed_id: sourceKey, records }, null, 2),
  );
}

export async function writeRawFeed(sourceKey: string, content: string): Promise<void> {
  await mkdir(path.dirname(feedPath(sourceKey)), { recursive: true });
  await writeFile(feedPath(sourceKey), content);
}

/** The name a Product created from a record is listed under on the home page. */
export function listedName(record: FeedRecord): RegExp {
  return new RegExp(`^${record.brand} ${record.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( –|$)`);
}

const DAY_MS = 86_400_000;

/** A record offered at `wasPrice` until `droppedDaysAgo` days ago (default 0: in the latest run), then at `price`. */
export type PriceHistory = { record: FeedRecord; wasPrice: string; price: string; droppedDaysAgo?: number };

/**
 * Seeds Price Observations through real Import Runs at past times: one run a
 * day, starting early enough that every earlier price is established for 15
 * days under the PROVISIONAL Deal Rules, ending with a run at `base` (now).
 * A record whose price drop clears its category's Deal Rule becomes a Deal.
 */
export async function importPriceHistory(key: string, histories: PriceHistory[], base = Date.now()): Promise<void> {
  const start = 15 + Math.max(0, ...histories.map((history) => history.droppedDaysAgo ?? 0));
  for (let days = start; days >= 0; days--) {
    await writeFeed(
      key,
      histories.map(({ record, wasPrice, price, droppedDaysAgo = 0 }) => ({
        ...record,
        price: days > droppedDaysAgo ? wasPrice : price,
      })),
    );
    const result = await runFeedSource(key, { now: new Date(base - days * DAY_MS) });
    if (result.status !== "succeeded" || result.counts.rejected || result.counts.held) {
      throw new Error(`Import Run of ${key} did not import every record: ${JSON.stringify(result)}`);
    }
  }
}

/** The search query that names a record's Product exactly ("Brand Title", without repeating the brand). */
export function exactName(record: FeedRecord): string {
  return record.title.toLowerCase().startsWith(`${record.brand.toLowerCase()} `)
    ? record.title
    : `${record.brand} ${record.title}`;
}
