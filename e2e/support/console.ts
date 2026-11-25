import { randomInt, randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { londonDate } from "@/lib/london-time";

/** A random valid EAN-13, so parallel tests never collide on Product identifiers. */
export function uniqueGtin(): string {
  const body = `50${String(randomInt(0, 10 ** 10)).padStart(10, "0")}`;
  const sum = [...body]
    .map(Number)
    .reverse()
    .reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1), 0);
  return `${body}${(10 - (sum % 10)) % 10}`;
}

/** A London calendar date `days` from today, as typed into a date input. */
export function daysFromToday(days: number): string {
  return londonDate(new Date(Date.now() + days * 86_400_000));
}

export type ProductFields = {
  brand: string;
  name: string;
  variantAttributes?: string;
  gtin?: string;
  mpn?: string;
  category: string;
};

export function uniqueProduct(overrides: Partial<ProductFields> = {}): ProductFields {
  return {
    brand: "Fjell",
    name: `Summit Trail Jacket ${randomUUID().slice(0, 8)}`,
    variantAttributes: "Colour: Slate\nSize: M",
    gtin: uniqueGtin(),
    category: "Clothing",
    ...overrides,
  };
}

export async function fillProductForm(page: Page, product: ProductFields) {
  await page.getByLabel("Brand").fill(product.brand);
  await page.getByLabel("Product name").fill(product.name);
  await page.getByLabel("Variant attributes").fill(product.variantAttributes ?? "");
  await page.getByLabel("GTIN").fill(product.gtin ?? "");
  await page.getByLabel("Manufacturer part number").fill(product.mpn ?? "");
  await page.getByLabel("Category").selectOption({ label: product.category });
}

/** Creates a Product through the console and returns its console URL. */
export async function createProduct(page: Page, product: ProductFields): Promise<string> {
  await page.goto("/editor/products/new");
  await fillProductForm(page, product);
  await page.getByRole("button", { name: "Create Product" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${product.brand} ${product.name}`);
  return page.url();
}

export const nations = ["England", "Scotland", "Wales", "Northern Ireland"] as const;
export type Nation = (typeof nations)[number];
export type NationDelivery = { delivers: "Delivers here" | "Doesn’t deliver here" | "Not known"; charge?: string };

export type OfferFields = {
  retailer: string;
  price: string;
  stockStatus: string;
  retailerUrl: string;
  /** Nations marked "Delivers here" with no charge; other nations "Not known" unless `delivery` says otherwise. */
  deliveryRegions: string[];
  delivery?: Partial<Record<Nation, NationDelivery>>;
  deliveryRestrictions?: string;
  vatBasis?: string;
  purchaseConditions?: string;
  sourceDetails?: string;
  expiresOn?: string;
  recheckOn?: string;
  comparisonPrice?: string;
  comparisonPriceSource?: string;
  comparisonPriceObservedAt?: string;
};

export function validOffer(overrides: Partial<OfferFields> = {}): OfferFields {
  return {
    retailer: "Northgate Electricals",
    price: "89.50",
    stockStatus: "In stock",
    retailerUrl: "https://www.northgate-electricals.example/p/summit-trail-jacket",
    deliveryRegions: ["England", "Wales"],
    sourceDetails: "Retailer product page, checked by the editor",
    recheckOn: daysFromToday(7),
    ...overrides,
  };
}

export async function fillOfferForm(page: Page, offer: OfferFields) {
  await page.getByLabel("Retailer", { exact: true }).selectOption({ label: offer.retailer });
  await page.getByLabel("Price (£)", { exact: true }).fill(offer.price);
  await page.getByLabel("Stock status").selectOption({ label: offer.stockStatus });
  await page.getByLabel("Retailer product URL").fill(offer.retailerUrl);
  if (offer.vatBasis) await page.getByLabel("VAT basis of the price").selectOption({ label: offer.vatBasis });
  await fillDelivery(page, offer);
  await page.getByLabel("Purchase conditions and promotion terms").fill(offer.purchaseConditions ?? "");
  await page.getByLabel("Offer source").fill(offer.sourceDetails ?? "");
  await page.getByLabel("Offer expires on").fill(offer.expiresOn ?? "");
  await page.getByLabel("Recheck by").fill(offer.recheckOn ?? "");
  await page.getByLabel("Comparison price (£)").fill(offer.comparisonPrice ?? "");
  await page.getByLabel("Comparison price source").fill(offer.comparisonPriceSource ?? "");
  await page.getByLabel("Comparison price observed at").fill(offer.comparisonPriceObservedAt ?? "");
}

/** Adds a Retailer Offer to the Product whose console page is open; lands on the offer page. */
export async function addOffer(page: Page, offer: OfferFields) {
  await page.getByRole("link", { name: "Add a Retailer Offer" }).click();
  await fillOfferForm(page, offer);
  await page.getByRole("button", { name: "Save Retailer Offer" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(`Retailer Offer from ${offer.retailer}`);
}

/** Fills the "Delivery by nation" fieldset: each nation's availability and charge. */
export async function fillDelivery(page: Page, offer: Pick<OfferFields, "deliveryRegions" | "delivery" | "deliveryRestrictions">) {
  const delivery = page.getByRole("group", { name: "Delivery by nation" });
  for (const nation of nations) {
    const stated: NationDelivery = offer.delivery?.[nation] ?? {
      delivers: offer.deliveryRegions.includes(nation) ? "Delivers here" : "Not known",
    };
    const group = delivery.getByRole("group", { name: nation, exact: true });
    await group.getByLabel(stated.delivers, { exact: true }).check();
    await group.getByLabel(`Delivery charge to ${nation} (£)`).fill(stated.charge ?? "");
  }
  await page.getByLabel("Delivery restrictions").fill(offer.deliveryRestrictions ?? "");
}
