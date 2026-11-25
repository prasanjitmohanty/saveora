import { formatMoney } from "@/lib/money";
import { instantToLondonLocal, londonDate } from "@/lib/london-time";
import type { ComparisonEvidence } from "./deals";
import type {
  CashbackTerms,
  CouponEligibility,
  CouponNotCountedReason,
  CouponTerms,
  PromotionValue,
  Stackability,
} from "./promotions";
import type { DeliveryRegion, PublicationState, StockStatus } from "./schema";

export const stockStatusLabels: Record<StockStatus, string> = {
  in_stock: "In stock",
  low_stock: "Low stock",
  out_of_stock: "Out of stock",
  preorder: "Pre-order",
  unknown: "Availability unknown",
};

export const deliveryRegionLabels: Record<DeliveryRegion, string> = {
  england: "England",
  scotland: "Scotland",
  wales: "Wales",
  northern_ireland: "Northern Ireland",
};

export const publicationStateLabels: Record<PublicationState, string> = {
  draft: "Draft",
  published: "Published",
  unpublished: "Unpublished",
};

export const auditActionLabels: Record<string, string> = {
  created: "Created",
  updated: "Updated",
  published: "Published",
  unpublished: "Unpublished",
  match_flagged: "Match flagged for review",
  match_confirmed: "Match confirmed",
  checked: "Checked, no changes",
  paused: "Feed Source paused",
  resumed: "Feed Source resumed",
};

/** Labels for audited fields, in display order. */
export const auditFieldLabels: Record<string, string> = {
  brand: "Brand",
  name: "Product name",
  variantAttributes: "Variant attributes",
  gtin: "GTIN",
  mpn: "Manufacturer part number",
  category: "Category",
  bundleItems: "Bundle contents",
  retailer: "Retailer",
  priceMinor: "Price",
  stockStatus: "Stock status",
  retailerUrl: "Retailer product URL",
  deliveryRegions: "Delivery regions",
  purchaseConditions: "Purchase conditions and promotion terms",
  sourceDetails: "Offer source",
  expiresOn: "Offer expires on",
  recheckOn: "Recheck by",
  comparisonPriceMinor: "Comparison price",
  comparisonPriceSource: "Comparison price source",
  comparisonPriceObservedAt: "Comparison price observed at",
  coupon: "Coupon Code",
  cashback: "Retailer Cashback",
  publicationState: "Publication state",
  needsMatchReview: "Product match",
  matchReviewNote: "Match review note",
  paused: "Import Runs",
};

const observedAtFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/London",
});

/** Human-readable form of an audited value. */
export function formatAuditValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "None";
  switch (field) {
    case "priceMinor":
    case "comparisonPriceMinor":
      return formatMoney({ amountMinor: Number(value), currency: "GBP" });
    case "stockStatus":
      return stockStatusLabels[value as StockStatus] ?? String(value);
    case "publicationState":
      return publicationStateLabels[value as PublicationState] ?? String(value);
    case "deliveryRegions": {
      const regions = value as DeliveryRegion[];
      return regions.length ? regions.map((region) => deliveryRegionLabels[region] ?? region).join(", ") : "None";
    }
    case "needsMatchReview":
      return value ? "Needs review" : "Confirmed";
    case "paused":
      return value ? "Paused" : "Active";
    case "comparisonPriceObservedAt":
      return observedAtFormat.format(new Date(String(value)));
    case "coupon":
      return describeCouponForAudit(value as CouponTerms);
    case "cashback":
      return describeCashbackForAudit(value as CashbackTerms);
    case "bundleItems":
      return (value as string[]).join("; ");
    case "variantAttributes":
      return (
        Object.entries(value as Record<string, string>)
          .map(([attribute, attributeValue]) => `${attribute}: ${attributeValue}`)
          .join("; ") || "None"
      );
    default:
      return String(value);
  }
}

/** Whole pence as a pounds string for form fields, e.g. 12999 → "129.99". */
export function penceToPounds(pence: number): string {
  return `${Math.floor(pence / 100)}.${String(pence % 100).padStart(2, "0")}`;
}

export function toLondonLocalInput(value: Date | null): string {
  return value ? instantToLondonLocal(value) : "";
}

const evidenceDateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Europe/London",
});

/**
 * A shopper-facing summary of the evidence for a comparison price, e.g.
 * "Price observed at £100.00 from 1–28 Oct 2026".
 */
export function describeComparisonEvidence(evidence: ComparisonEvidence): string {
  const price = formatMoney(evidence.price);
  if (evidence.kind === "editor") {
    return `Retailer price of ${price} evidenced on ${evidenceDateFormat.format(evidence.observedAt)} (source: ${evidence.source})`;
  }
  return londonDate(evidence.from) === londonDate(evidence.to)
    ? `Price observed at ${price} on ${evidenceDateFormat.format(evidence.to)}`
    : `Price observed at ${price} from ${evidenceDateFormat.formatRange(evidence.from, evidence.to)}`;
}

const regionList = new Intl.ListFormat("en-GB", { style: "long", type: "conjunction" });

/** Where an offer delivers, e.g. "Delivers to England and Wales" or "Delivers across the UK". */
export function describeDeliveryRegions(regions: readonly DeliveryRegion[]): string {
  const known = Object.keys(deliveryRegionLabels) as DeliveryRegion[];
  if (known.every((region) => regions.includes(region))) return "Delivers across the UK";
  if (!regions.length) return "Delivery regions not stated";
  return `Delivers to ${regionList.format(known.filter((region) => regions.includes(region)).map((region) => deliveryRegionLabels[region]))}`;
}

/** A London calendar date (`YYYY-MM-DD`) for shoppers, e.g. "31 Dec 2026". */
export function formatLondonDate(date: string): string {
  return evidenceDateFormat.format(new Date(`${date}T12:00:00Z`));
}

/** A promotion value, e.g. "10% off", "£5.00 off" or "£20.00 back". */
export function describePromotionValue(value: PromotionValue, effect: "off" | "back"): string {
  const amount = value.kind === "percent" ? `${value.percent}%` : formatMoney({ amountMinor: value.amountMinor, currency: "GBP" });
  return `${amount} ${effect}`;
}

export function describeCouponEligibility(eligibility: CouponEligibility): string {
  if (eligibility.audience === "everyone") return "Every shopper";
  if (eligibility.audience === "restricted") return eligibility.restriction;
  return "Not stated";
}

export const stackabilityLabels: Record<Stackability, string> = {
  yes: "Yes, the source says so",
  no: "No, the source says not",
  not_stated: "Not stated",
};

/** Why a coupon's saving isn't counted, for shoppers. */
export const couponNotCountedLabels: Record<CouponNotCountedReason, string> = {
  restricted: "Only some shoppers can use this code",
  eligibility_not_stated: "The source doesn’t say who can use this code",
  reduction_not_stated: "The source doesn’t state the reduction in a form we can check",
  minimum_spend_not_met: "This price is below the code’s minimum spend",
  reduction_exceeds_price: "The stated reduction is more than this price",
  not_combinable: "The source doesn’t confirm the code can be combined with the reduction already in this price",
  unverified: "The code hasn’t been checked in the last 24 hours",
};

function describeCouponForAudit(coupon: CouponTerms): string {
  const parts = [
    coupon.reduction ? describePromotionValue(coupon.reduction, "off") : "reduction not stated",
    ...(coupon.minimumSpendMinor === null
      ? []
      : [`minimum spend ${formatMoney({ amountMinor: coupon.minimumSpendMinor, currency: "GBP" })}`]),
    coupon.eligibility.audience === "not_stated" ? "who can use it not stated" : describeCouponEligibility(coupon.eligibility),
    `combinable: ${stackabilityLabels[coupon.stackable]}`,
    ...(coupon.expiresOn ? [`ends ${formatLondonDate(coupon.expiresOn)}`] : []),
    ...(coupon.terms ? [`terms: ${coupon.terms}`] : []),
    `source: ${coupon.source}`,
  ];
  return `${coupon.code}: ${parts.join("; ")}`;
}

function describeCashbackForAudit(cashback: CashbackTerms): string {
  return [
    describePromotionValue(cashback.amount, "back"),
    `who can claim: ${cashback.eligibility ?? "not stated"}`,
    `how to claim: ${cashback.redemption ?? "not stated"}`,
    ...(cashback.expiresOn ? [`ends ${formatLondonDate(cashback.expiresOn)}`] : []),
    `source: ${cashback.source}`,
  ].join("; ");
}
