import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { closeDb } from "@/db/client";
import { saveProduct, saveRetailer, saveRetailerOffer } from "@/modules/catalog";

test.afterAll(async () => {
  await closeDb();
});

test.describe("Product page", () => {
  test("shows a seeded Product with its Retailer Offers, cheapest first", async ({ page }) => {
    const response = await page.goto("/products/lumio-aero-wireless-headphones-midnight-black");

    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle("Lumio Aero Wireless Headphones – Midnight Black | Saveora");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Lumio Aero Wireless Headphones");

    const details = page.getByRole("region", { name: "Product details" });
    await expect(details).toContainText("Midnight Black");
    await expect(details).toContainText("5012345678900");
    await expect(details).toContainText("LAERO-BLK");

    const offers = page.getByRole("table", { name: "Retailer offers" });
    const rows = offers.getByRole("row");
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(1)).toContainText("Harbour Home");
    await expect(rows.nth(1)).toContainText("£124.50");
    await expect(rows.nth(1)).toContainText("Low stock");
    await expect(rows.nth(2)).toContainText("Northgate Electricals");
    await expect(rows.nth(2)).toContainText("£129.99");
    await expect(rows.nth(2)).toContainText("In stock");
    await expect(rows.nth(3)).toContainText("Kestrel Tech");
    await expect(rows.nth(3)).toContainText("£139.00");
    await expect(rows.nth(3)).toContainText("Out of stock");
    await expect(rows.nth(1)).toContainText("20 Nov 2026");
  });

  test("formats prices of £1,000 or more in pounds sterling", async ({ page }) => {
    await page.goto("/products/corvid-55-inch-4k-oled-tv");

    const offers = page.getByRole("table", { name: "Retailer offers" });
    await expect(offers.getByRole("row").nth(1)).toContainText("£1,299.00");
    await expect(offers.getByRole("row").nth(2)).toContainText("£1,349.99");
    await expect(offers.getByRole("row").nth(2)).toContainText("Pre-order");
  });

  test("tells the shopper when a Product has no Retailer Offers", async ({ page }) => {
    const response = await page.goto("/products/brewcraft-pour-over-kettle-1-litre");

    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Brewcraft Pour-Over Kettle");
    await expect(page.getByText("No retailer offers are currently available for this product.")).toBeVisible();
    await expect(page.getByRole("table", { name: "Retailer offers" })).toHaveCount(0);
  });

  test("shows a Product and Retailer Offer persisted through the catalog", async ({ page }) => {
    await saveRetailer({ slug: "fell-and-field", name: "Fell & Field Outdoors" });
    await saveProduct({
      slug: "fjord-trail-running-shoes-slate-uk-9",
      brand: "Fjord",
      name: "Trail Running Shoes",
      gtin: "5012345678931",
      mpn: "FJ-TRS-SL-9",
      variantAttributes: { Colour: "Slate", Size: "UK 9" },
    });
    const offer = {
      productSlug: "fjord-trail-running-shoes-slate-uk-9",
      retailerSlug: "fell-and-field",
      source: "e2e",
      externalId: "fell-and-field:FJ-TRS-SL-9",
      stockStatus: "in_stock",
      lastCheckedAt: new Date("2026-11-21T14:05:00Z"),
      publicationState: "published",
    } as const;
    await saveRetailerOffer({ ...offer, price: { amountMinor: 8495, currency: "GBP" } });

    await page.goto("/products/fjord-trail-running-shoes-slate-uk-9");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Fjord Trail Running Shoes");
    const offerRow = page.getByRole("table", { name: "Retailer offers" }).getByRole("row").nth(1);
    await expect(offerRow).toContainText("Fell & Field Outdoors");
    await expect(offerRow).toContainText("£84.95");

    await saveRetailerOffer({ ...offer, price: { amountMinor: 7995, currency: "GBP" } });

    await page.reload();
    const rows = page.getByRole("table", { name: "Retailer offers" }).getByRole("row");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText("£79.95");
  });

  test("responds with 404 for an unknown Product", async ({ page }) => {
    const response = await page.goto("/products/no-such-product");

    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Product not found");
  });

  test("has no detectable WCAG 2.2 AA violations", async ({ page }) => {
    await page.goto("/products/lumio-aero-wireless-headphones-midnight-black");

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });
});

test.describe("Home page", () => {
  test("finds a seeded Product by name from the search box", async ({ page }) => {
    const response = await page.goto("/");

    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle(/Saveora/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en-GB");

    await page.getByRole("search").getByRole("searchbox").fill("Lumio Aero Wireless Headphones");
    await page.getByRole("search").getByRole("button", { name: "Search" }).click();
    await page.getByRole("link", { name: "Lumio Aero Wireless Headphones – Midnight Black" }).click();
    await expect(page).toHaveURL(/\/products\/lumio-aero-wireless-headphones-midnight-black$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Lumio Aero Wireless Headphones");
  });

  test("has no detectable WCAG 2.2 AA violations", async ({ page }) => {
    await page.goto("/");

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });
});
