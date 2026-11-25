// Deterministic catalog fixtures for local development and the end-to-end
// suite. They stand in for affiliate feeds so the catalog works offline.
// Retailers, brands and identifiers are fictional.
import {
  saveProduct,
  saveRetailer,
  saveRetailerOffer,
  type ProductInput,
  type RetailerInput,
  type RetailerOfferInput,
} from "./index";

const FIXTURE_SOURCE = "fixture";
const LAST_CHECKED_AT = new Date("2026-11-20T09:30:00Z");

// Approved domains use the reserved `.example` TLD so links can never reach a real site.
export const fixtureRetailers: RetailerInput[] = [
  { slug: "northgate-electricals", name: "Northgate Electricals", approvedDomains: ["northgate-electricals.example"] },
  { slug: "harbour-home", name: "Harbour Home", approvedDomains: ["harbourhome.example"] },
  { slug: "kestrel-tech", name: "Kestrel Tech", approvedDomains: ["kestrel-tech.example", "kestrel.example"] },
  { slug: "canny-outfitters", name: "Canny Outfitters", approvedDomains: ["canny-outfitters.example"] },
];

export const fixtureProducts: ProductInput[] = [
  {
    slug: "lumio-aero-wireless-headphones-midnight-black",
    brand: "Lumio",
    name: "Aero Wireless Headphones",
    gtin: "5012345678900",
    mpn: "LAERO-BLK",
    variantAttributes: { Colour: "Midnight Black" },
    categorySlug: "technology",
  },
  {
    slug: "corvid-55-inch-4k-oled-tv",
    brand: "Corvid",
    name: "4K OLED TV",
    gtin: "5012345678917",
    mpn: "CV-OLED55",
    variantAttributes: { "Screen size": "55-inch" },
    categorySlug: "tvs",
  },
  {
    slug: "brewcraft-pour-over-kettle-1-litre",
    brand: "Brewcraft",
    name: "Pour-Over Kettle",
    gtin: "5012345678924",
    mpn: "BC-POK-1L",
    variantAttributes: { Capacity: "1 litre", Finish: "Brushed steel" },
    categorySlug: "home-appliances",
  },
];

type FixtureOffer = Omit<
  RetailerOfferInput,
  "source" | "externalId" | "lastCheckedAt" | "price" | "publicationState"
> & {
  pricePence: number;
};

const offers: FixtureOffer[] = [
  {
    productSlug: "lumio-aero-wireless-headphones-midnight-black",
    retailerSlug: "northgate-electricals",
    pricePence: 12999,
    stockStatus: "in_stock",
  },
  {
    productSlug: "lumio-aero-wireless-headphones-midnight-black",
    retailerSlug: "harbour-home",
    pricePence: 12450,
    stockStatus: "low_stock",
  },
  {
    productSlug: "lumio-aero-wireless-headphones-midnight-black",
    retailerSlug: "kestrel-tech",
    pricePence: 13900,
    stockStatus: "out_of_stock",
  },
  {
    productSlug: "corvid-55-inch-4k-oled-tv",
    retailerSlug: "northgate-electricals",
    pricePence: 129900,
    stockStatus: "in_stock",
  },
  {
    productSlug: "corvid-55-inch-4k-oled-tv",
    retailerSlug: "kestrel-tech",
    pricePence: 134999,
    stockStatus: "preorder",
  },
];

export const fixtureRetailerOffers: RetailerOfferInput[] = offers.map(({ pricePence, ...offer }) => ({
  ...offer,
  source: FIXTURE_SOURCE,
  externalId: `${offer.retailerSlug}:${offer.productSlug}`,
  price: { amountMinor: pricePence, currency: "GBP" },
  lastCheckedAt: LAST_CHECKED_AT,
  publicationState: "published",
}));

/** Idempotently loads the fixtures through the catalog's public interface. */
export async function seedCatalog(): Promise<void> {
  for (const retailer of fixtureRetailers) await saveRetailer(retailer);
  for (const product of fixtureProducts) await saveProduct(product);
  for (const offer of fixtureRetailerOffers) await saveRetailerOffer(offer);
}
