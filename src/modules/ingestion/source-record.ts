// The network-agnostic shape of an offer supplied by a Feed Source.
//
// A source adapter (the fixture file adapter today; an affiliate network
// adapter once #3 approves a network) maps its own field names onto
// `SourceRecordFields`. `normaliseSourceRecord` then applies the same
// validation to every source, so ingestion never depends on one network's
// vocabulary. Field set: docs/research/affiliate-network-diligence.md §6.
import { normaliseGtin, type DeliveryRegion, type StockStatus } from "@/modules/catalog";
import { parsePounds, type Money } from "@/lib/money";

/** One source record as an adapter read it: normalized field names, unvalidated values. */
export type SourceRecordFields = {
  merchantProductId?: string;
  advertiserId?: string;
  variantGroupId?: string;
  gtin?: string;
  mpn?: string;
  brand?: string;
  title?: string;
  description?: string;
  imageUrl?: string;
  /** The retailer's product page. */
  landingUrl?: string;
  /** The network's tracking deep link. */
  trackingUrl?: string;
  size?: string;
  colour?: string;
  condition?: string;
  /** The partner's own category label, mapped to the taxonomy per source. */
  partnerCategory?: string;
  /** Decimal amounts in major units, e.g. "129.99". */
  currentPrice?: string;
  wasPrice?: string;
  currency?: string;
  availability?: string;
  stockQuantity?: string;
  deliveryCost?: string;
  /** UK nation names, or GB/UK for all four. */
  deliveryRegions?: string[];
  promotionText?: string;
  /** ISO 8601 date-times. */
  offerExpiresAt?: string;
  sourceLastUpdatedAt?: string;
};

/** A validated source record, ready to be matched to a Product and stored as a Retailer Offer. */
export type SourceRecord = {
  /** Stable id of the record within its Feed Source: `advertiserId:merchantProductId`. */
  recordId: string;
  network: string;
  feedId: string;
  advertiserId: string;
  merchantProductId: string;
  variantGroupId: string | null;
  gtin: string | null;
  mpn: string | null;
  brand: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  landingUrl: string | null;
  trackingUrl: string | null;
  size: string | null;
  colour: string | null;
  condition: "new";
  partnerCategory: string | null;
  currentPrice: Money;
  /** The source's "was" price, only kept when higher than the current price. */
  wasPrice: Money | null;
  stockStatus: StockStatus;
  stockQuantity: number | null;
  deliveryCost: Money | null;
  deliveryRegions: DeliveryRegion[];
  promotionText: string | null;
  offerExpiresAt: Date | null;
  sourceLastUpdatedAt: Date | null;
};

export type NormaliseResult =
  | { ok: true; record: SourceRecord }
  | { ok: false; recordId: string | null; reasons: string[] };

const availabilityTerms: Record<string, StockStatus> = {
  in_stock: "in_stock",
  instock: "in_stock",
  available: "in_stock",
  limited_availability: "low_stock",
  low_stock: "low_stock",
  out_of_stock: "out_of_stock",
  outofstock: "out_of_stock",
  sold_out: "out_of_stock",
  discontinued: "out_of_stock",
  preorder: "preorder",
  pre_order: "preorder",
  backorder: "preorder",
};

const ALL_NATIONS: DeliveryRegion[] = ["england", "scotland", "wales", "northern_ireland"];
const regionTerms: Record<string, DeliveryRegion[]> = {
  england: ["england"],
  scotland: ["scotland"],
  wales: ["wales"],
  northern_ireland: ["northern_ireland"],
  gb: ALL_NATIONS,
  uk: ALL_NATIONS,
  united_kingdom: ALL_NATIONS,
};

const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

function term(value: string): string {
  return value.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function text(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** Validates and normalises one source record, collecting every reason it can't be accepted. */
export function normaliseSourceRecord(
  fields: SourceRecordFields,
  feed: { network: string; feedId: string },
): NormaliseResult {
  const reasons: string[] = [];
  const limit = (value: string | null, max: number, label: string) => {
    if (value && value.length > max) reasons.push(`${label} is longer than ${max} characters`);
  };

  const merchantProductId = text(fields.merchantProductId);
  const advertiserId = text(fields.advertiserId);
  if (!merchantProductId) reasons.push("Merchant product id is missing");
  limit(merchantProductId, 200, "Merchant product id");
  if (!advertiserId) reasons.push("Advertiser id is missing");
  limit(advertiserId, 100, "Advertiser id");
  const recordId = merchantProductId && advertiserId ? `${advertiserId}:${merchantProductId}` : null;

  const brand = text(fields.brand);
  const title = text(fields.title);
  if (!brand) reasons.push("Brand is missing");
  limit(brand, 100, "Brand");
  if (!title) reasons.push("Title is missing");
  limit(title, 200, "Title");

  let gtin: string | null = null;
  const suppliedGtin = text(fields.gtin);
  if (suppliedGtin) {
    gtin = normaliseGtin(suppliedGtin);
    if (!gtin) reasons.push(`GTIN ${suppliedGtin} is not a valid GTIN`);
  }
  const mpn = text(fields.mpn);
  limit(mpn, 100, "MPN");

  const condition = text(fields.condition);
  if (!condition) reasons.push("Condition is missing");
  else if (term(condition) !== "new") reasons.push(`Condition is “${condition}”; only new items are listed`);

  const currency = text(fields.currency)?.toUpperCase() ?? null;
  if (!currency) reasons.push("Currency is missing");
  else if (currency !== "GBP") reasons.push(`Currency ${currency} is not supported; only GBP prices are accepted`);

  const amount = (value: string | undefined, label: string): number | null => {
    const supplied = text(value);
    if (!supplied) return null;
    const minor = parsePounds(supplied);
    if (minor === null) reasons.push(`${label} “${supplied}” is not an amount like 129.99`);
    return minor;
  };
  const currentPriceMinor = amount(fields.currentPrice, "Current price");
  if (!text(fields.currentPrice)) reasons.push("Current price is missing");
  const wasPriceMinor = amount(fields.wasPrice, "Was price");
  const deliveryCostMinor = amount(fields.deliveryCost, "Delivery cost");

  const availability = text(fields.availability);
  const stockStatus = availability ? availabilityTerms[term(availability)] : undefined;
  if (!availability) reasons.push("Availability is missing");
  else if (!stockStatus) reasons.push(`Availability “${availability}” is not recognised`);

  let stockQuantity: number | null = null;
  const suppliedQuantity = text(fields.stockQuantity);
  if (suppliedQuantity) {
    if (/^\d{1,9}$/.test(suppliedQuantity)) stockQuantity = Number(suppliedQuantity);
    else reasons.push(`Stock quantity “${suppliedQuantity}” is not a whole number`);
  }

  const deliveryRegions = new Set<DeliveryRegion>();
  for (const supplied of (fields.deliveryRegions ?? []).map((region) => region.trim()).filter(Boolean)) {
    const regions = regionTerms[term(supplied)];
    if (regions) regions.forEach((region) => deliveryRegions.add(region));
    else reasons.push(`Delivery region “${supplied}” is not recognised`);
  }

  const url = (value: string | undefined, label: string, httpsOnly: boolean): string | null => {
    const supplied = text(value);
    if (!supplied) return null;
    let parsed: URL;
    try {
      parsed = new URL(supplied);
    } catch {
      reasons.push(`${label} is not a valid URL`);
      return null;
    }
    if (supplied.length > 2048) reasons.push(`${label} is longer than 2048 characters`);
    else if (parsed.protocol !== "https:" && (httpsOnly || parsed.protocol !== "http:")) {
      reasons.push(`${label} must be an https URL`);
    }
    return supplied;
  };
  // A plain-http product URL is stored but blocks publication, like an editor's would.
  const landingUrl = url(fields.landingUrl, "Product URL", false);
  const trackingUrl = url(fields.trackingUrl, "Tracking link", true);
  const imageUrl = url(fields.imageUrl, "Image URL", true);

  const instant = (value: string | undefined, label: string): Date | null => {
    const supplied = text(value);
    if (!supplied) return null;
    const parsed = ISO_DATE_TIME.test(supplied) ? new Date(supplied) : null;
    if (!parsed || Number.isNaN(parsed.getTime())) {
      reasons.push(`${label} “${supplied}” is not a date and time`);
      return null;
    }
    return parsed;
  };
  const offerExpiresAt = instant(fields.offerExpiresAt, "Offer expiry");
  const sourceLastUpdatedAt = instant(fields.sourceLastUpdatedAt, "Last updated time");

  const description = text(fields.description);
  limit(description, 5000, "Description");
  const promotionText = text(fields.promotionText);
  limit(promotionText, 2000, "Promotion text");
  const variantGroupId = text(fields.variantGroupId);
  limit(variantGroupId, 200, "Variant group id");
  const size = text(fields.size);
  limit(size, 100, "Size");
  const colour = text(fields.colour);
  limit(colour, 100, "Colour");
  const partnerCategory = text(fields.partnerCategory);
  limit(partnerCategory, 500, "Category");

  if (reasons.length) return { ok: false, recordId, reasons };

  const money = (amountMinor: number): Money => ({ amountMinor, currency: "GBP" });
  return {
    ok: true,
    record: {
      recordId: recordId!,
      network: feed.network,
      feedId: feed.feedId,
      advertiserId: advertiserId!,
      merchantProductId: merchantProductId!,
      variantGroupId,
      gtin,
      mpn,
      brand: brand!,
      title: title!,
      description,
      imageUrl,
      landingUrl,
      trackingUrl,
      size,
      colour,
      condition: "new",
      partnerCategory,
      currentPrice: money(currentPriceMinor!),
      wasPrice: wasPriceMinor !== null && wasPriceMinor > currentPriceMinor! ? money(wasPriceMinor) : null,
      stockStatus: stockStatus!,
      stockQuantity,
      deliveryCost: deliveryCostMinor === null ? null : money(deliveryCostMinor),
      deliveryRegions: ALL_NATIONS.filter((region) => deliveryRegions.has(region)),
      promotionText,
      offerExpiresAt,
      sourceLastUpdatedAt,
    },
  };
}
