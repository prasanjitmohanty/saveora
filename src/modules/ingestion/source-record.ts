// The network-agnostic shape of an offer supplied by a Feed Source.
//
// A source adapter (the fixture file adapter today; an affiliate network
// adapter once #3 approves a network) maps its own field names onto
// `SourceRecordFields`. `normaliseSourceRecord` then applies the same
// validation to every source, so ingestion never depends on one network's
// vocabulary. Field set: docs/research/affiliate-network-diligence.md §6.
import {
  deliveryRegionLabels,
  normaliseGtin,
  parsePromotionValue,
  type CouponEligibility,
  type DeliveryRegion,
  type DeliveryTerms,
  type PromotionValue,
  type Stackability,
  type StockStatus,
  type VatBasis,
} from "@/modules/catalog";
import { parsePounds, type Money } from "@/lib/money";
import { parseDeliveryRestrictions } from "./delivery-restrictions";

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
  /**
   * One delivery charge for the offer. It applies to every nation the record
   * delivers to, unless restriction text the normaliser can't read might change it.
   */
  deliveryCost?: string;
  /** Delivery charges for particular nations (nation name → amount); they override `deliveryCost`. */
  deliveryCosts?: Record<string, string>;
  /** Nations delivered to: UK nation names, GB (England, Scotland, Wales) or UK (all four). Others stay unknown. */
  deliveryRegions?: string[];
  /** Nations the source says it doesn't deliver to. */
  excludedDeliveryRegions?: string[];
  /** Free-text delivery restrictions, e.g. "Not available in Northern Ireland"; kept as stated. */
  deliveryRestrictions?: string;
  /** Whether the price includes VAT, e.g. "inc VAT" or "ex VAT"; not stated when absent. */
  vatBasis?: string;
  /** Free-text promotion terms; shown as the retailer stated them, never counted as a saving. */
  promotionText?: string;
  /** ISO 8601 date-times. */
  offerExpiresAt?: string;
  sourceLastUpdatedAt?: string;
  /** A voucher (Coupon Code) shoppers apply at checkout, with its structured terms. */
  voucherCode?: string;
  /** An amount like "5.00" or a percentage like "10%". */
  voucherDiscount?: string;
  voucherMinimumSpend?: string;
  /** Who can use the code, e.g. "all", "new customers", "app only". */
  voucherEligibility?: string;
  /** Whether the code combines with the current price and other promotions: "yes" or "no". */
  voucherStackable?: string;
  voucherTerms?: string;
  voucherExpiresAt?: string;
  /** Retailer-funded cashback: an amount like "20.00" or a percentage like "5%". */
  cashbackAmount?: string;
  cashbackEligibility?: string;
  cashbackRedemption?: string;
  cashbackExpiresAt?: string;
  /** A Bundle's contents: each included Product by GTIN, or by brand and MPN, with its quantity. */
  bundleItems?: { gtin?: string; mpn?: string; brand?: string; title?: string; quantity?: string }[];
};

/** One Product a Bundle includes, identified as the source identified it. */
export type SourceBundleItem = {
  gtin: string | null;
  mpn: string | null;
  brand: string | null;
  title: string | null;
  quantity: number;
};

/** A voucher's terms as the source stated them. */
export type SourceVoucher = {
  code: string;
  discount: PromotionValue | null;
  minimumSpend: Money | null;
  eligibility: CouponEligibility;
  stackable: Stackability;
  terms: string | null;
  expiresAt: Date | null;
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
  /** Availability and known cost per launch nation; nothing the source didn't state is assumed. */
  delivery: DeliveryTerms;
  vatBasis: VatBasis;
  promotionText: string | null;
  offerExpiresAt: Date | null;
  sourceLastUpdatedAt: Date | null;
  voucher: SourceVoucher | null;
  cashback: SourceCashback | null;
  /** Null unless the record is a Bundle. */
  bundleItems: SourceBundleItem[] | null;
};

/** Retailer Cashback as the source stated it. */
export type SourceCashback = {
  amount: PromotionValue;
  eligibility: string | null;
  redemption: string | null;
  expiresAt: Date | null;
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
const GREAT_BRITAIN: DeliveryRegion[] = ["england", "scotland", "wales"];
const regionTerms: Record<string, DeliveryRegion[]> = {
  england: ["england"],
  scotland: ["scotland"],
  wales: ["wales"],
  northern_ireland: ["northern_ireland"],
  gb: GREAT_BRITAIN,
  great_britain: GREAT_BRITAIN,
  uk: ALL_NATIONS,
  united_kingdom: ALL_NATIONS,
};

const vatTerms: Record<string, VatBasis> = {
  inc: "includes",
  incl: "includes",
  including: "includes",
  included: "includes",
  includes: "includes",
  inclusive: "includes",
  inc_vat: "includes",
  incl_vat: "includes",
  including_vat: "includes",
  includes_vat: "includes",
  vat_included: "includes",
  ex: "excludes",
  excl: "excludes",
  excluding: "excludes",
  excluded: "excludes",
  excludes: "excludes",
  exclusive: "excludes",
  ex_vat: "excludes",
  excl_vat: "excludes",
  excluding_vat: "excludes",
  excludes_vat: "excludes",
  vat_excluded: "excludes",
  plus_vat: "excludes",
  not_stated: "not_stated",
};

const everyoneTerms = new Set(["all", "everyone", "all_customers", "all_shoppers", "any_customer", "all_users"]);
const restrictionTerms: Record<string, string> = {
  new_customers: "New customers only",
  new_customers_only: "New customers only",
  new_customer: "New customers only",
  app: "App only",
  app_only: "App only",
  members: "Members only",
  members_only: "Members only",
  students: "Students only",
  students_only: "Students only",
};

/** Anything but an explicit "everyone" restricts a code to some shoppers; nothing stated stays unknown. */
function voucherEligibility(value: string | null): CouponEligibility {
  if (!value) return { audience: "not_stated" };
  const key = term(value);
  if (everyoneTerms.has(key)) return { audience: "everyone" };
  return { audience: "restricted", restriction: restrictionTerms[key] ?? value };
}

/** Only an explicit yes or no counts as stated. */
function voucherStackable(value: string | null): Stackability {
  const key = value ? term(value) : "";
  if (["yes", "true", "y", "stackable", "combinable"].includes(key)) return "yes";
  if (["no", "false", "n", "not_stackable", "not_combinable"].includes(key)) return "no";
  return "not_stated";
}

/**
 * Each launch nation's delivery availability and known cost. Nations a source
 * names (or that its restriction text names unambiguously) are delivered to or
 * not; others stay unknown. Restriction text that names a nation narrows GB/UK
 * coverage; any other disagreement leaves the nation unknown. A single delivery
 * cost applies where the record delivers only when no unread restriction text
 * could change it.
 */
function normaliseDelivery(
  fields: SourceRecordFields,
  reasons: string[],
  amount: (value: string | undefined, label: string) => number | null,
): DeliveryTerms {
  const nations = (supplied: string[] | undefined) => {
    const named = new Set<DeliveryRegion>();
    const broad = new Set<DeliveryRegion>();
    for (const value of (supplied ?? []).map((region) => region.trim()).filter(Boolean)) {
      const regions = regionTerms[term(value)];
      if (!regions) reasons.push(`Delivery region “${value}” is not recognised`);
      else regions.forEach((region) => (regions.length === 1 ? named : broad).add(region));
    }
    return { named, all: new Set([...named, ...broad]) };
  };
  const listed = nations(fields.deliveryRegions);
  const excluded = nations(fields.excludedDeliveryRegions);
  for (const region of ALL_NATIONS) {
    if (listed.all.has(region) && excluded.all.has(region)) {
      reasons.push(`${deliveryRegionLabels[region]} is listed as both delivered to and not delivered to`);
    }
  }

  const restrictions = text(fields.deliveryRestrictions);
  if (restrictions && restrictions.length > 2000) reasons.push("Delivery restrictions are longer than 2000 characters");
  const stated = restrictions ? parseDeliveryRestrictions(restrictions) : { availability: {}, understood: true };

  const deliversTo: DeliveryRegion[] = [];
  const doesNotDeliverTo: DeliveryRegion[] = [];
  for (const region of ALL_NATIONS) {
    const structured = listed.all.has(region) ? "available" : excluded.all.has(region) ? "unavailable" : null;
    const fromText = stated.availability[region] ?? null;
    let availability = structured ?? fromText;
    if (structured && fromText && structured !== fromText) {
      const narrowsBroadCoverage = structured === "available" && !listed.named.has(region);
      availability = narrowsBroadCoverage ? fromText : null;
    }
    if (availability === "available") deliversTo.push(region);
    if (availability === "unavailable") doesNotDeliverTo.push(region);
  }

  const costs: Partial<Record<DeliveryRegion, number>> = {};
  const flatCost = amount(fields.deliveryCost, "Delivery cost");
  if (flatCost !== null && stated.understood) deliversTo.forEach((region) => (costs[region] = flatCost));
  const perNation: [DeliveryRegion, number | null][] = [];
  for (const [key, value] of Object.entries(fields.deliveryCosts ?? {})) {
    const regions = regionTerms[term(key)];
    if (regions?.length !== 1) {
      reasons.push(`Delivery cost region “${key}” is not recognised`);
      continue;
    }
    const region = regions[0]!;
    perNation.push([region, amount(value, `Delivery cost for ${deliveryRegionLabels[region]}`)]);
  }
  for (const [region, costMinor] of perNation) {
    if (!listed.all.has(region)) {
      const nation = deliveryRegionLabels[region];
      reasons.push(`Delivery cost for ${nation} is given, but ${nation} isn’t listed as a delivery region`);
    } else if (costMinor !== null && deliversTo.includes(region)) costs[region] = costMinor;
  }
  return { deliversTo, doesNotDeliverTo, costs, restrictions };
}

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

  const delivery = normaliseDelivery(fields, reasons, amount);

  const vatText = text(fields.vatBasis);
  const vatBasis: VatBasis | undefined = vatText ? vatTerms[term(vatText)] : "not_stated";
  if (!vatBasis) reasons.push(`VAT basis “${vatText}” is not recognised`);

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

  const voucherCode = text(fields.voucherCode);
  const voucherDiscountText = text(fields.voucherDiscount);
  const voucherDiscount = voucherDiscountText ? parsePromotionValue(voucherDiscountText) : null;
  if (voucherDiscountText && !voucherDiscount) {
    reasons.push(`Voucher discount “${voucherDiscountText}” is not an amount like 5.00 or a percentage like 10%`);
  }
  const voucherMinimumSpend = amount(fields.voucherMinimumSpend, "Voucher minimum spend");
  const voucherTerms = text(fields.voucherTerms);
  limit(voucherTerms, 2000, "Voucher terms");
  const voucherRestriction = text(fields.voucherEligibility);
  limit(voucherRestriction, 200, "Voucher eligibility");
  const voucherExpiresAt = instant(fields.voucherExpiresAt, "Voucher expiry");
  if (voucherCode && !/^\S{1,50}$/.test(voucherCode)) {
    reasons.push(`Voucher code “${voucherCode}” must be 1 to 50 characters without spaces`);
  }
  const voucherDetails = [fields.voucherDiscount, fields.voucherMinimumSpend, fields.voucherEligibility, fields.voucherStackable, fields.voucherTerms, fields.voucherExpiresAt];
  if (!voucherCode && voucherDetails.some((value) => text(value))) {
    reasons.push("Voucher terms are given without a voucher code");
  }

  const cashbackText = text(fields.cashbackAmount);
  const cashbackAmount = cashbackText ? parsePromotionValue(cashbackText) : null;
  if (cashbackText && !cashbackAmount) {
    reasons.push(`Cashback “${cashbackText}” is not an amount like 20.00 or a percentage like 5%`);
  }
  const cashbackEligibility = text(fields.cashbackEligibility);
  limit(cashbackEligibility, 1000, "Cashback eligibility");
  const cashbackRedemption = text(fields.cashbackRedemption);
  limit(cashbackRedemption, 1000, "Cashback redemption terms");
  const cashbackExpiresAt = instant(fields.cashbackExpiresAt, "Cashback expiry");
  if (!cashbackText && (cashbackEligibility || cashbackRedemption || text(fields.cashbackExpiresAt))) {
    reasons.push("Cashback terms are given without a cashback amount");
  }

  let bundleItems: SourceBundleItem[] | null = null;
  if (fields.bundleItems?.length) {
    bundleItems = [];
    if (fields.bundleItems.length > 20) reasons.push("A Bundle can list at most 20 items");
    for (const [index, item] of fields.bundleItems.slice(0, 20).entries()) {
      const label = `Bundle item ${index + 1}`;
      const suppliedGtin = text(item.gtin);
      const itemGtin = suppliedGtin ? normaliseGtin(suppliedGtin) : null;
      if (suppliedGtin && !itemGtin) reasons.push(`${label} GTIN ${suppliedGtin} is not a valid GTIN`);
      const itemMpn = text(item.mpn);
      const itemBrand = text(item.brand);
      if (!suppliedGtin && !(itemMpn && itemBrand)) reasons.push(`${label} needs a GTIN, or a brand and MPN`);
      const suppliedQuantity = text(item.quantity) ?? "1";
      const quantity = /^\d{1,2}$/.test(suppliedQuantity) ? Number(suppliedQuantity) : 0;
      if (quantity < 1) reasons.push(`${label} quantity “${suppliedQuantity}” is not a whole number from 1 to 99`);
      bundleItems.push({ gtin: itemGtin, mpn: itemMpn, brand: itemBrand, title: text(item.title), quantity });
    }
    if (bundleItems.length === 1 && bundleItems[0]!.quantity === 1) {
      reasons.push("A Bundle must include more than one item");
    }
  }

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
      delivery,
      vatBasis: vatBasis!,
      promotionText,
      offerExpiresAt,
      sourceLastUpdatedAt,
      voucher: voucherCode
        ? {
            code: voucherCode,
            discount: voucherDiscount,
            minimumSpend: voucherMinimumSpend === null ? null : money(voucherMinimumSpend),
            eligibility: voucherEligibility(voucherRestriction),
            stackable: voucherStackable(text(fields.voucherStackable)),
            terms: voucherTerms,
            expiresAt: voucherExpiresAt,
          }
        : null,
      cashback: cashbackAmount
        ? {
            amount: cashbackAmount,
            eligibility: cashbackEligibility,
            redemption: cashbackRedemption,
            expiresAt: cashbackExpiresAt,
          }
        : null,
      bundleItems,
    },
  };
}
