import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { closeDb } from "@/db/client";
import { uniqueGtin } from "./support/console";
import { feedRecord, harbourHomeRecord, importPriceHistory, type FeedRecord } from "./support/feeds";
import { searchFor } from "./support/search";

// Deal Rules come from config/deal-rules.provisional.json (set by playwright.config.ts):
// Technology needs 10% and £10.00, Home & garden 10% and £5.00, Fashion 15% and £5.00,
// each against a price observed for 14 of the last 90 days.

test.afterAll(async () => {
  await closeDb();
});

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
}

const dealList = (page: Page) => page.getByRole("list", { name: "Deals" });
const dealCards = (page: Page) => dealList(page).getByRole("article");
const filters = (page: Page) => page.getByRole("form", { name: "Filter and sort Deals" });

async function expectDeals(page: Page, names: string[]) {
  await expect(dealCards(page).getByRole("heading")).toHaveText(names.map((name) => new RegExp(`^${name}`)));
}

/** A unique brand, one lower-case word, so a test's searches only find its own Products. */
function uniqueBrand(prefix: string): string {
  return `${prefix}${randomUUID().replaceAll("-", "").slice(0, 7)}`;
}

/**
 * A searchable catalogue of one brand, imported with a price history so most
 * offers are Deals. Prices are £ (was → now) and drops are days ago:
 *   Aero Headphones (Northgate)          100 → 80   20%  today      England, Wales
 *   Travel Case for <headphones MPN>      40 → 20   50%  1 day      England, Wales
 *   Trail Jacket (Northgate)             120 → 90   25%  2 days     England, Wales
 *   Trail Jacket (Harbour Home)          120 → 84   30%  3 days     England, Wales
 *   Pour Kettle, out of stock             60 → 45   25%  4 days     England, Wales
 *   Pocket Speaker (Canny Outfitters)     60 → 48   20%  5 days     Scotland only
 *   Wool Scarf (Canny Outfitters)         30 → 20   33%  today      England, Wales
 *   Desk Lamp                             40 → 40   no Deal
 */
test.describe("Searching and filtering Deals", () => {
  test.describe.configure({ mode: "default", timeout: 90_000 });

  const brand = uniqueBrand("zx");
  const record = (title: string, overrides: Partial<FeedRecord> = {}) =>
    feedRecord({ brand, title, mpn: `${brand}-${randomUUID().slice(0, 4)}`, category: "Audio", ...overrides });
  const headphones = record("Aero Headphones");
  const headphonesMpn = headphones.mpn!;
  const travelCase = record(`Travel Case for ${headphonesMpn}`);
  const jacket = record("Trail Jacket", { category: "Outdoor > Jackets" });
  const kettle = record("Pour Kettle", { category: "Kitchen", availability: "out of stock" });
  const speaker = record("Pocket Speaker", {
    advertiser_id: "2003",
    link: `https://canny-outfitters.example/p/${randomUUID().slice(0, 8)}`,
    delivery_regions: ["scotland"],
  });
  const scarf = record("Wool Scarf", {
    advertiser_id: "2003",
    category: "Outdoor > Jackets",
    link: `https://canny-outfitters.example/p/${randomUUID().slice(0, 8)}`,
  });
  const lamp = record("Desk Lamp", { category: "Kitchen" });
  const name = (entry: FeedRecord) => `${brand} ${entry.title}`;

  test.beforeAll(async () => {
    test.setTimeout(90_000);
    await importPriceHistory("e2e-search", [
      { record: headphones, wasPrice: "100.00", price: "80.00", droppedDaysAgo: 0 },
      { record: travelCase, wasPrice: "40.00", price: "20.00", droppedDaysAgo: 1 },
      { record: jacket, wasPrice: "120.00", price: "90.00", droppedDaysAgo: 2 },
      { record: harbourHomeRecord(jacket), wasPrice: "120.00", price: "84.00", droppedDaysAgo: 3 },
      { record: kettle, wasPrice: "60.00", price: "45.00", droppedDaysAgo: 4 },
      { record: speaker, wasPrice: "60.00", price: "48.00", droppedDaysAgo: 5 },
      { record: scarf, wasPrice: "30.00", price: "20.00", droppedDaysAgo: 0 },
      { record: lamp, wasPrice: "40.00", price: "40.00" },
    ]);
  });

  test("an exact MPN or GTIN match ranks first, ahead of bigger savings that only mention it", async ({ page }) => {
    await searchFor(page, headphonesMpn);
    await expectDeals(page, [name(headphones), name(travelCase)]);

    await searchFor(page, headphones.gtin!);
    await expect(dealCards(page).first().getByRole("heading")).toHaveText(new RegExp(`^${name(headphones)}`));
  });

  test("brand, partial and model-word searches find matching Deals", async ({ page }) => {
    await searchFor(page, brand);
    await expect(page.getByText("7 Deals", { exact: true })).toBeVisible();
    await expect(dealCards(page)).toHaveCount(7);

    await searchFor(page, brand.slice(0, -1));
    await expect(dealCards(page)).toHaveCount(7);

    await searchFor(page, `${brand} jacket`);
    await expectDeals(page, [name(jacket), name(jacket)]);

    await searchFor(page, `${brand} headphone`);
    await expectDeals(page, [name(headphones)]);
  });

  test("a Deal card shows the price, verified saving, retailer and availability", async ({ page }) => {
    await searchFor(page, `${brand} kettle`);
    const card = dealCards(page).first();
    await expect(card.getByRole("heading")).toHaveText(`${name(kettle)} – Slate`);
    await expect(card).toContainText("Deal");
    await expect(card).toContainText("£45.00");
    await expect(card).toContainText("Save £15.00 (25%)");
    await expect(card).toContainText("Comparison price £60.00");
    await expect(card).toContainText("Northgate Electricals");
    await expect(card).toContainText("Out of stock");
    await expect(card).toContainText("Delivers to England and Wales");
    await card.getByRole("link", { name: new RegExp(`^${name(kettle)}`) }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name(kettle));
  });

  test("filters by retailer", async ({ page }) => {
    await searchFor(page, brand);
    await filters(page).getByLabel("Retailer").selectOption({ label: "Harbour Home" });
    await filters(page).getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/retailer=harbour-home/);
    await expect(dealCards(page)).toHaveCount(1);
    await expect(dealCards(page).first()).toContainText("Harbour Home");
    await expect(dealCards(page).first()).toContainText("£84.00");
  });

  test("filters by price range", async ({ page }) => {
    await searchFor(page, brand);
    await filters(page).getByLabel("Minimum price (£)").fill("50");
    await filters(page).getByLabel("Maximum price (£)").fill("100");
    await filters(page).getByRole("button", { name: "Apply" }).click();
    await expect(dealCards(page)).toHaveCount(3);
    for (const price of ["£80.00", "£84.00", "£90.00"]) await expect(dealList(page)).toContainText(price);

    await filters(page).getByLabel("Maximum price (£)").fill("cheap");
    await filters(page).getByRole("button", { name: "Apply" }).click();
    await expect(filters(page).getByLabel("Maximum price (£)")).toHaveAccessibleDescription(
      /Enter a maximum price in pounds, like 25 or 24.99/,
    );
  });

  test("filters by minimum verified saving", async ({ page }) => {
    await searchFor(page, brand);
    await filters(page).getByLabel("Minimum verified saving").selectOption({ label: "30% or more" });
    await filters(page).getByRole("button", { name: "Apply" }).click();
    await expect(dealCards(page)).toHaveCount(3);
    for (const saving of ["(50%)", "(33%)", "(30%)"]) await expect(dealList(page)).toContainText(saving);
  });

  test("filters by stock status", async ({ page }) => {
    await searchFor(page, brand);
    await filters(page).getByLabel("Availability").selectOption({ label: "Out of stock" });
    await filters(page).getByRole("button", { name: "Apply" }).click();
    await expectDeals(page, [name(kettle)]);

    await filters(page).getByLabel("Availability").selectOption({ label: "In stock" });
    await filters(page).getByRole("button", { name: "Apply" }).click();
    await expect(dealCards(page)).toHaveCount(6);
  });

  test("filters by delivery region, excluding offers that don't deliver there", async ({ page }) => {
    await searchFor(page, brand);
    await filters(page).getByLabel("Delivers to").selectOption({ label: "Scotland" });
    await filters(page).getByRole("button", { name: "Apply" }).click();
    await expectDeals(page, [name(speaker)]);

    await filters(page).getByLabel("Delivers to").selectOption({ label: "Northern Ireland" });
    await filters(page).getByRole("button", { name: "Apply" }).click();
    await expect(dealCards(page)).toHaveCount(0);
  });

  test("sorts by relevance by default, or by newest Deal or biggest verified saving", async ({ page }) => {
    await searchFor(page, headphonesMpn);
    await expect(filters(page).getByLabel("Sort by")).toHaveValue("relevance");

    await searchFor(page, brand);
    await filters(page).getByLabel("Sort by").selectOption({ label: "Biggest verified saving" });
    await filters(page).getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/sort=saving/);
    await expectDeals(page, [
      name(travelCase),
      name(scarf),
      name(jacket),
      name(jacket),
      name(kettle),
      name(headphones),
      name(speaker),
    ]);
    await expect(dealCards(page).nth(2)).toContainText("Harbour Home");

    await filters(page).getByLabel("Sort by").selectOption({ label: "Newest Deals" });
    await filters(page).getByRole("button", { name: "Apply" }).click();
    await expect(dealCards(page).nth(2).getByRole("heading")).toHaveText(new RegExp(`^${name(travelCase)}`));
    await expect(dealCards(page).nth(3)).toContainText("Northgate Electricals");
    await expect(dealCards(page).nth(4)).toContainText("Harbour Home");
    await expect(dealCards(page).nth(5).getByRole("heading")).toHaveText(new RegExp(`^${name(kettle)}`));
    await expect(dealCards(page).nth(6).getByRole("heading")).toHaveText(new RegExp(`^${name(speaker)}`));
  });

  test("tells the shopper when nothing matches", async ({ page }) => {
    await searchFor(page, `${brand} submarine`);
    await expect(page.getByRole("heading", { name: "No Deals match your search" })).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "browse Deals by category" })).toBeVisible();
  });

  test("an exact Product match without a Deal links to its Product page to compare current prices", async ({
    page,
  }) => {
    await searchFor(page, lamp.gtin!);
    const matches = page.getByRole("region", { name: "Matching products" });
    await expect(matches.getByRole("article")).toHaveCount(1);
    await expect(matches).toContainText(`${name(lamp)} – Slate`);
    await expect(matches).not.toContainText("£");
    await expect(dealCards(page)).toHaveCount(0);

    await searchFor(page, name(lamp));
    await page.getByRole("link", { name: `Compare current prices for ${name(lamp)}` }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name(lamp));
    await expect(page.getByRole("table", { name: "Retailer offers" })).toContainText("£40.00");
  });

  test("category pages list the Deals in a category and its subcategories", async ({ page }) => {
    await page.goto("/categories/home-and-garden");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Home & garden");
    await page.getByRole("navigation", { name: "Subcategories" }).getByRole("link", { name: "Home appliances" }).click();
    await expect(page).toHaveURL(/\/categories\/home-appliances$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Home appliances");
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Home & garden");
    await expect(dealList(page)).toContainText(name(kettle));
    await expect(dealList(page)).not.toContainText(name(headphones));

    await page.goto("/categories/home-and-garden");
    await expect(dealList(page)).toContainText(name(kettle));
    await expectNoAxeViolations(page);

    expect((await page.goto("/categories/no-such-category"))?.status()).toBe(404);
  });

  test("retailer pages list the retailer's Deals in recommended order", async ({ page }) => {
    await page.goto("/retailers/canny-outfitters");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Canny Outfitters");
    await expect(filters(page).getByLabel("Sort by")).toHaveValue("recommended");
    await expectDeals(page, [name(scarf), name(speaker)]);
    await expect(page.getByText("Commission never affects the order")).toBeVisible();
    await expectNoAxeViolations(page);

    expect((await page.goto("/retailers/no-such-retailer"))?.status()).toBe(404);
  });

  test("the home page offers search, category navigation and recently verified Deals", async ({ page }) => {
    await page.goto("/");
    const search = page.getByRole("search");
    await expect(search).toHaveCount(1);
    const categories = page.getByRole("navigation", { name: "Categories" });
    for (const category of ["Technology", "Phones", "Home & garden", "Fashion", "Shoes"]) {
      await expect(categories.getByRole("link", { name: category, exact: true })).toBeVisible();
    }
    await expect(page.getByRole("heading", { name: "Recently verified Deals" })).toBeVisible();
    await expect(dealCards(page).first()).toContainText("Save £");
    await expect(page.getByRole("link", { name: "How we rank" }).first()).toBeVisible();
    await expectNoAxeViolations(page);

    await search.getByRole("searchbox").fill(brand);
    await search.getByRole("button", { name: "Search" }).click();
    await expect(page).toHaveURL(new RegExp(`/search\\?q=${brand}`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Deals matching “${brand}”`);
    await expect(dealCards(page)).toHaveCount(7);
    await expectNoAxeViolations(page);
  });
});

test.describe("Paging through results without JavaScript", () => {
  test.describe.configure({ mode: "default", timeout: 90_000 });
  test.use({ javaScriptEnabled: false });

  const brand = uniqueBrand("pg");
  const records = Array.from({ length: 13 }, (_, index) =>
    feedRecord({ brand, title: `Bud ${index + 1}`, category: "Audio", gtin: uniqueGtin() }),
  );

  test.beforeAll(async () => {
    test.setTimeout(90_000);
    await importPriceHistory(
      "e2e-search-pages",
      records.map((record, index) => ({ record, wasPrice: "100.00", price: `${80 - index}.00` })),
    );
  });

  test("search, filters, sorting and pagination work with plain links and forms", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("search").getByRole("searchbox").fill(brand);
    await page.getByRole("search").getByRole("button", { name: "Search" }).click();
    await expect(page.getByText("Showing 1–12 of 13 Deals")).toBeVisible();
    await expect(dealCards(page)).toHaveCount(12);

    await filters(page).getByLabel("Sort by").selectOption({ label: "Biggest verified saving" });
    await filters(page).getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/sort=saving/);
    await expect(dealCards(page).first()).toContainText(`${brand} Bud 13`);

    const pagination = page.getByRole("navigation", { name: "Pagination" });
    await pagination.getByRole("link", { name: "Next page" }).click();
    await expect(page).toHaveURL(new RegExp(`q=${brand}.*sort=saving.*page=2|page=2.*q=${brand}`));
    await expect(page.getByText("Showing 13–13 of 13 Deals")).toBeVisible();
    await expect(dealCards(page)).toHaveCount(1);
    await expect(dealCards(page).first()).toContainText(`${brand} Bud 1`);
    await expect(pagination.getByRole("link", { name: "Page 2" })).toHaveAttribute("aria-current", "page");
    await pagination.getByRole("link", { name: "Previous page" }).click();
    await expect(dealCards(page)).toHaveCount(12);
  });
});

test.describe("Comparing a Product's Retailer Offers", () => {
  test("a cheaper Direct Retailer Link offer is labelled and listed first, not demoted", async ({ page }) => {
    const brand = uniqueBrand("cp");
    const affiliate = feedRecord({ brand, title: "Field Binoculars", category: "Audio" });
    const direct = harbourHomeRecord(affiliate, { tracking_link: null });
    await importPriceHistory("e2e-compare", [
      { record: affiliate, wasPrice: "100.00", price: "100.00" },
      { record: direct, wasPrice: "120.00", price: "90.00" },
    ]);

    await searchFor(page, `${brand} Field Binoculars`);
    await expectDeals(page, [`${brand} Field Binoculars`]);
    await dealCards(page).first().getByRole("link").first().click();

    const rows = page.getByRole("table", { name: "Retailer offers" }).getByRole("row");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(1)).toContainText("Harbour Home");
    await expect(rows.nth(1)).toContainText("£90.00");
    await expect(rows.nth(1).getByText("Deal", { exact: true })).toBeVisible();
    await expect(rows.nth(1)).toContainText("Direct retailer link – we don’t earn commission");
    const directLink = rows.nth(1).getByRole("link", { name: "View at Harbour Home" });
    await expect(directLink).toHaveAttribute("href", /^\/go\/[0-9a-f-]{36}$/);
    await expect(directLink).toHaveAttribute("rel", "nofollow");
    await expect(directLink).not.toHaveAttribute("target", /.+/);

    await expect(rows.nth(2)).toContainText("Northgate Electricals");
    await expect(rows.nth(2)).toContainText("£100.00");
    await expect(rows.nth(2)).toContainText("No verified saving");
    await expect(rows.nth(2)).toContainText("Affiliate link – we may earn commission");
    await expect(rows.nth(2).getByRole("link", { name: "View at Northgate Electricals" })).toHaveAttribute(
      "rel",
      "sponsored nofollow",
    );
    await expectNoAxeViolations(page);
  });
});

test.describe("Search engines", () => {
  const siteUrl = "http://localhost:3100";

  test("robots.txt keeps crawlers out of the editor console and click redirects and points to the sitemap", async ({
    request,
  }) => {
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toContain("Disallow: /editor");
    expect(robots).toContain("Disallow: /go");
    expect(robots).toContain(`Sitemap: ${siteUrl}/sitemap.xml`);
  });

  test("the sitemap lists indexable pages only", async ({ request }) => {
    const sitemap = await (await request.get("/sitemap.xml")).text();
    for (const path of ["/", "/categories/technology", "/categories/phones", "/retailers/harbour-home"]) {
      expect(sitemap).toContain(`<loc>${siteUrl}${path}</loc>`);
    }
    expect(sitemap).toContain(`<loc>${siteUrl}/products/lumio-pulse-wireless-earbuds-white</loc>`);
    expect(sitemap).not.toContain("/products/brewcraft-pour-over-kettle-1-litre");
    expect(sitemap).not.toContain("/search");
    expect(sitemap).not.toContain("/editor");
  });

  test("category, retailer and Product pages are indexable with canonical URLs; variants and searches are not", async ({
    page,
  }) => {
    const robots = page.locator('meta[name="robots"]');
    const canonical = page.locator('link[rel="canonical"]');

    await page.goto("/categories/technology");
    await expect(page).toHaveTitle("Technology Deals | Saveora");
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /Technology/);
    await expect(canonical).toHaveAttribute("href", `${siteUrl}/categories/technology`);
    await expect(robots).toHaveCount(0);

    await page.goto("/categories/technology?sort=newest&page=2");
    await expect(robots).toHaveAttribute("content", "noindex, follow");
    await expect(canonical).toHaveAttribute("href", `${siteUrl}/categories/technology`);

    await page.goto("/retailers/harbour-home");
    await expect(page).toHaveTitle("Harbour Home Deals | Saveora");
    await expect(canonical).toHaveAttribute("href", `${siteUrl}/retailers/harbour-home`);
    await expect(robots).toHaveCount(0);

    await page.goto("/products/lumio-pulse-wireless-earbuds-white");
    await expect(canonical).toHaveAttribute("href", `${siteUrl}/products/lumio-pulse-wireless-earbuds-white`);
    await expect(robots).toHaveCount(0);

    await page.goto("/products/brewcraft-pour-over-kettle-1-litre");
    await expect(robots).toHaveAttribute("content", "noindex, follow");

    await page.goto("/search?q=lumio");
    await expect(robots).toHaveAttribute("content", "noindex, follow");
  });

  test("the How we rank page explains the order and has no detectable WCAG 2.2 AA violations", async ({ page }) => {
    await page.goto("/how-we-rank");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("How we rank Deals");
    await expect(page.getByRole("main")).toContainText("Commission never affects the order");
    await expectNoAxeViolations(page);
  });
});
