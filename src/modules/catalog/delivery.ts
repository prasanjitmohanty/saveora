// Region-aware delivery: where a Retailer Offer is delivered among the four
// launch nations, what delivery costs there, and the delivered total a
// shopper can expect. Every nation is available, unavailable or unknown, and
// a cost is known (pence, 0 = free) or not; nothing is inferred from missing
// data. A delivered total needs a chosen nation the offer is known to deliver
// to with a known cost. Delivered totals never change Deal status, verified
// savings or ranking, which stay based on the item price.
import { formatMoney, type Money } from "@/lib/money";
import { deliveryRegionLabels } from "./presentation";
import { deliveryRegions, type DeliveryRegion } from "./schema";

export { vatBases, type VatBasis } from "./vat";

export type DeliveryAvailability = "available" | "unavailable" | "unknown";

/** Delivery terms of a Retailer Offer as its source stated them (stored on the offer). */
export type DeliveryTerms = {
  /** Nations the source says the offer is delivered to. */
  deliversTo: DeliveryRegion[];
  /** Nations the source says it isn't delivered to. */
  doesNotDeliverTo: DeliveryRegion[];
  /** Known delivery cost in pence (0 = free) for nations it is delivered to. */
  costs: Partial<Record<DeliveryRegion, number>>;
  /** Delivery restrictions and limits as the source stated them. */
  restrictions: string | null;
};

export type RegionalDelivery = { region: DeliveryRegion; availability: DeliveryAvailability; cost: Money | null };

/** Delivery per launch nation (in `deliveryRegions` order), with the source's stated restrictions. */
export type OfferDelivery = { regions: RegionalDelivery[]; restrictions: string | null };

export function offerDelivery(terms: DeliveryTerms): OfferDelivery {
  return {
    regions: deliveryRegions.map((region) => {
      const availability: DeliveryAvailability = terms.deliversTo.includes(region)
        ? "available"
        : terms.doesNotDeliverTo.includes(region)
          ? "unavailable"
          : "unknown";
      const costMinor = terms.costs[region];
      return {
        region,
        availability,
        cost:
          availability === "available" && typeof costMinor === "number" ? { amountMinor: costMinor, currency: "GBP" } : null,
      };
    }),
    restrictions: terms.restrictions?.trim() || null,
  };
}

const nationList = new Intl.ListFormat("en-GB", { style: "long", type: "conjunction" });

function names(regions: RegionalDelivery[]): string {
  return nationList.format(regions.map(({ region }) => deliveryRegionLabels[region]));
}

/** Where an offer delivers, e.g. "Delivers to England and Wales · Doesn’t deliver to Scotland · Northern Ireland not confirmed". */
export function describeDeliveryCoverage(delivery: OfferDelivery): string {
  const by = (availability: DeliveryAvailability) =>
    delivery.regions.filter((entry) => entry.availability === availability);
  const [available, unavailable, unknown] = [by("available"), by("unavailable"), by("unknown")];
  if (available.length === delivery.regions.length) return "Delivers across the UK";
  if (unknown.length === delivery.regions.length) return "Delivery regions not stated";
  return [
    available.length ? `Delivers to ${names(available)}` : null,
    unavailable.length ? `Doesn’t deliver to ${names(unavailable)}` : null,
    unknown.length ? `${names(unknown)} not confirmed` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function chargeText(cost: Money): string {
  return cost.amountMinor === 0 ? "Free delivery" : `${formatMoney(cost)} delivery`;
}

/** Known delivery charges where the offer delivers, grouped by amount, e.g. ["£3.99 delivery to England and Wales"]. */
export function describeDeliveryCharges(delivery: OfferDelivery): string[] {
  const available = delivery.regions.filter((entry) => entry.availability === "available");
  const groups = new Map<number | null, RegionalDelivery[]>();
  for (const entry of available) {
    const key = entry.cost?.amountMinor ?? null;
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  const lines: string[] = [];
  for (const [amountMinor, entries] of [...groups].sort(([a], [b]) => (a ?? Infinity) - (b ?? Infinity))) {
    if (amountMinor === null) continue;
    const where = entries.length === delivery.regions.length ? "across the UK" : `to ${names(entries)}`;
    lines.push(`${chargeText(entries[0]!.cost!)} ${where}`);
  }
  const unstated = groups.get(null);
  if (unstated) lines.push(`Delivery charge not stated for ${names(unstated)}`);
  return lines;
}

/** An offer seen from one chosen nation. */
export type RegionalOffer = {
  region: DeliveryRegion;
  availability: DeliveryAvailability;
  /** Null unless the offer delivers there and the charge is known. */
  deliveryCost: Money | null;
  /** The item price (or the price with a counted Coupon Code) plus delivery; null whenever either isn't known. */
  deliveredTotal: { total: Money; itemPrice: Money; code: string | null } | null;
};

export type RegionalOfferInput = {
  delivery: OfferDelivery;
  region: DeliveryRegion;
  price: Money;
  /** The price with a Coupon Code, only when the coupon rules count its saving. */
  priceWithCode: { code: string; price: Money } | null;
};

export function assessRegionalOffer(input: RegionalOfferInput): RegionalOffer {
  const entry = input.delivery.regions.find(({ region }) => region === input.region)!;
  const itemPrice = input.priceWithCode?.price ?? input.price;
  const deliveryCost = entry.availability === "available" ? entry.cost : null;
  return {
    region: input.region,
    availability: entry.availability,
    deliveryCost,
    deliveredTotal: deliveryCost
      ? {
          total: { amountMinor: itemPrice.amountMinor + deliveryCost.amountMinor, currency: itemPrice.currency },
          itemPrice,
          code: input.priceWithCode?.code ?? null,
        }
      : null,
  };
}

/** Delivery to the chosen nation, e.g. "£3.99 delivery to Wales" or "Doesn’t deliver to Scotland". */
export function describeRegionalDelivery(regional: RegionalOffer): string {
  const nation = deliveryRegionLabels[regional.region];
  if (regional.availability === "unavailable") return `Doesn’t deliver to ${nation}`;
  if (regional.availability === "unknown") return `Delivery to ${nation} not confirmed`;
  if (!regional.deliveryCost) return `Delivers to ${nation} – delivery charge not stated`;
  return `${chargeText(regional.deliveryCost)} to ${nation}`;
}

/** Shopper order on a Product page with a chosen nation: offers that deliver there, then unconfirmed, then those that don't. */
export const availabilityOrder: Record<DeliveryAvailability, number> = { available: 0, unknown: 1, unavailable: 2 };
