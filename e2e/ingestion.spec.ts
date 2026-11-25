import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { closeDb } from "@/db/client";
import { saveProduct } from "@/modules/catalog";
import { runFeedSource } from "@/modules/ingestion";
import { uniqueGtin } from "./support/console";
import { signInAsNewEditor } from "./support/editor";
import {
  exactName,
  feedRecord,
  harbourHomeRecord,
  listedName,
  writeFeed,
  writeRawFeed,
  type FeedRecord,
} from "./support/feeds";
import { openListedProduct, searchFor } from "./support/search";

test.afterAll(async () => {
  await closeDb();
});

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
}

/** Opens the public Product page a record's Product is listed under when searched for by name. */
async function openProductPage(page: Page, record: FeedRecord): Promise<string> {
  await openListedProduct(page, record);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(record.title.replace(/^Fjell /, ""));
  return page.url();
}

function offerRows(page: Page) {
  return page.getByRole("table", { name: "Retailer offers" }).getByRole("row");
}

async function openFeedSource(page: Page, name: string) {
  await page.goto("/editor/ingestion");
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Feed Source: ${name}`);
}

async function openLatestRun(page: Page, sourceName: string) {
  await openFeedSource(page, sourceName);
  await page.getByRole("table", { name: "Recent Import Runs" }).getByRole("row").nth(1).getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Import Run of ${sourceName}`);
}

const consoleNavigation = (page: Page) => page.getByRole("navigation", { name: "Editor console" });
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const noOffers = "No retailer offers are currently available for this product.";

test.describe("Importing Retailer Offers from a Feed Source", () => {
  test("a successful import publishes the source's Retailer Offers on one public Product page", async ({ page }) => {
    const jacket = feedRecord({ price: "89.50", availability: "in_stock" });
    const sameJacket = harbourHomeRecord(jacket, { price: "92.00", availability: "limited availability" });
    await writeFeed("e2e-import", [jacket, sameJacket]);

    const result = await runFeedSource("e2e-import");
    expect(result).toMatchObject({ status: "succeeded", counts: { created: 2, rejected: 0, held: 0 } });

    await openListedProduct(page, jacket);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Fjell ${jacket.title}`);
    await expect(page.getByRole("region", { name: "Product details" })).toContainText(jacket.gtin!);
    const rows = offerRows(page);
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(1)).toContainText("Northgate Electricals");
    await expect(rows.nth(1)).toContainText("£89.50");
    await expect(rows.nth(1)).toContainText("In stock");
    await expect(rows.nth(2)).toContainText("Harbour Home");
    await expect(rows.nth(2)).toContainText("£92.00");
    await expect(rows.nth(2)).toContainText("Low stock");
  });

  test("seeding imports the pilot fixture feed onto the public Product page", async ({ page }) => {
    await page.goto("/products/lumio-pulse-wireless-earbuds-white");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Lumio Pulse Wireless Earbuds");
    const rows = offerRows(page);
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(1)).toContainText("Northgate Electricals");
    await expect(rows.nth(1)).toContainText("£79.99");
    await expect(rows.nth(2)).toContainText("Harbour Home");
  });

  test("re-running the same feed creates no duplicate Products or Retailer Offers", async ({ page }) => {
    const jacket = feedRecord();
    await writeFeed("e2e-reimport", [jacket, harbourHomeRecord(jacket)]);

    expect(await runFeedSource("e2e-reimport")).toMatchObject({ status: "succeeded", counts: { created: 2 } });
    expect(await runFeedSource("e2e-reimport")).toMatchObject({
      status: "succeeded",
      counts: { records: 2, created: 0, updated: 0, unchanged: 2, rejected: 0, missing: 0 },
    });

    await searchFor(page, exactName(jacket));
    await expect(page.getByRole("link", { name: listedName(jacket) })).toHaveCount(1);
    await openProductPage(page, jacket);
    await expect(offerRows(page)).toHaveCount(3);
  });

  test("changed price and availability update the Product page; dropped and expired offers stop being offered", async ({
    page,
  }) => {
    const jacket = feedRecord({ price: "89.50", availability: "in stock" });
    const boots = feedRecord({ title: `Tarn Walking Boots ${randomUUID().slice(0, 8)}`, price: "120.00" });
    await writeFeed("e2e-changes", [jacket, boots]);
    expect(await runFeedSource("e2e-changes")).toMatchObject({ status: "succeeded", counts: { created: 2 } });
    const jacketUrl = await openProductPage(page, jacket);
    await expect(offerRows(page).nth(1)).toContainText("£89.50");
    const bootsUrl = await openProductPage(page, boots);

    await writeFeed("e2e-changes", [{ ...jacket, price: "79.00", availability: "out of stock" }]);
    expect(await runFeedSource("e2e-changes")).toMatchObject({
      status: "succeeded",
      counts: { updated: 1, missing: 1 },
    });
    await page.goto(jacketUrl);
    await expect(offerRows(page).nth(1)).toContainText("£79.00");
    await expect(offerRows(page).nth(1)).toContainText("Out of stock");
    await page.goto(bootsUrl);
    await expect(offerRows(page).nth(1)).toContainText("Out of stock");

    await writeFeed("e2e-changes", [{ ...jacket, availability: "in stock", expires_at: daysAgo(2) }, boots]);
    expect(await runFeedSource("e2e-changes")).toMatchObject({
      status: "succeeded",
      counts: { updated: 2, held: 1 },
    });
    await page.goto(jacketUrl);
    await expect(page.getByText(noOffers)).toBeVisible();
    await page.goto(bootsUrl);
    await expect(offerRows(page).nth(1)).toContainText("£120.00");
    await expect(offerRows(page).nth(1)).toContainText("In stock");
  });

  test("malformed records are rejected with reasons, without partial data, while valid records import", async ({
    page,
  }) => {
    const valid = feedRecord();
    const badPrice = feedRecord({ price: "eighty" });
    const euros = feedRecord({ currency: "EUR" });
    const refurbished = feedRecord({ condition: "refurbished" });
    const badGtin = feedRecord({ gtin: "5012345678932" });
    await writeFeed("e2e-malformed", [valid, badPrice, euros, refurbished, badGtin, "not a record"]);

    expect(await runFeedSource("e2e-malformed")).toMatchObject({
      status: "succeeded",
      counts: { records: 6, created: 1, rejected: 5 },
    });

    await searchFor(page, exactName(valid));
    await expect(page.getByRole("link", { name: listedName(valid) })).toBeVisible();
    for (const rejected of [badPrice, euros, refurbished, badGtin]) {
      await searchFor(page, exactName(rejected));
      await expect(page.getByRole("link", { name: listedName(rejected) })).toHaveCount(0);
    }

    await signInAsNewEditor(page);
    await openLatestRun(page, "E2E malformed feed");
    const rejections = page.getByRole("table", { name: "Rejected records" });
    await expect(rejections.getByRole("row")).toHaveCount(6);
    const row = (recordId: string) => rejections.getByRole("row").filter({ hasText: recordId });
    await expect(row(`2001:${badPrice.id}`)).toContainText("Current price “eighty” is not an amount like 129.99");
    await expect(row(`2001:${euros.id}`)).toContainText("Currency EUR is not supported; only GBP prices are accepted");
    await expect(row(`2001:${refurbished.id}`)).toContainText("Condition is “refurbished”; only new items are listed");
    await expect(row(`2001:${badGtin.id}`)).toContainText("GTIN 5012345678932 is not a valid GTIN");
    await expect(row("No record id")).toContainText("Record is not an object");
  });

  test("a feed that can't be read changes nothing and shows as a failed run; retrying imports it", async ({ page }) => {
    const jacket = feedRecord({ price: "89.50" });
    await writeFeed("e2e-feed-failure", [jacket]);
    expect(await runFeedSource("e2e-feed-failure")).toMatchObject({ status: "succeeded", counts: { created: 1 } });

    await writeRawFeed("e2e-feed-failure", '{ "format": "saveora-fixture-feed/v1", "records": [');
    expect(await runFeedSource("e2e-feed-failure")).toMatchObject({
      status: "failed",
      failureReason: "The feed is not valid JSON",
      counts: { records: 0, created: 0, updated: 0, missing: 0 },
    });
    await writeRawFeed(
      "e2e-feed-failure",
      JSON.stringify({ format: "partner-feed/v2", network: "fixture", feed_id: "x", records: [{ ...jacket, price: "1" }] }),
    );
    expect(await runFeedSource("e2e-feed-failure")).toMatchObject({
      status: "failed",
      failureReason: "The feed format is not saveora-fixture-feed/v1",
    });

    const jacketUrl = await openProductPage(page, jacket);
    await expect(offerRows(page).nth(1)).toContainText("£89.50");
    await expect(offerRows(page).nth(1)).toContainText("In stock");

    await signInAsNewEditor(page);
    await page.goto("/editor/ingestion");
    await expect(page.getByRole("row", { name: /E2E failing feed/ })).toContainText("Failed");
    await openLatestRun(page, "E2E failing feed");
    const failure = page.getByRole("alert").filter({ hasText: "This Import Run failed" });
    await expect(failure).toContainText("The feed format is not saveora-fixture-feed/v1");
    await expect(failure).toContainText("Nothing was imported, so the catalog is unchanged.");

    await writeFeed("e2e-feed-failure", [{ ...jacket, price: "84.00" }]);
    expect(await runFeedSource("e2e-feed-failure")).toMatchObject({ status: "succeeded", counts: { updated: 1 } });
    await page.goto(jacketUrl);
    await expect(offerRows(page).nth(1)).toContainText("£84.00");
  });

  test("an operator pauses a Feed Source, which stops its runs while public pages keep working", async ({ page }) => {
    const jacket = feedRecord({ price: "89.50" });
    await writeFeed("e2e-pause", [jacket]);
    expect(await runFeedSource("e2e-pause")).toMatchObject({ status: "succeeded" });

    const operator = await signInAsNewEditor(page, "operator");
    await consoleNavigation(page).getByRole("link", { name: "Feed ingestion" }).click();
    await page.getByRole("link", { name: "E2E pausable feed", exact: true }).click();
    const status = page.getByRole("region", { name: "Status" });
    await status.getByRole("button", { name: "Pause Feed Source" }).click();
    await expect(status).toContainText("Status: Paused");

    await writeFeed("e2e-pause", [{ ...jacket, price: "10.00" }]);
    expect(await runFeedSource("e2e-pause")).toEqual({ status: "skipped", reason: "paused" });
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    const jacketUrl = await openProductPage(page, jacket);
    await expect(offerRows(page).nth(1)).toContainText("£89.50");

    await openFeedSource(page, "E2E pausable feed");
    const history = page.getByRole("table", { name: "Audit history" }).getByRole("row");
    await expect(history.nth(1)).toContainText("Feed Source paused");
    await expect(history.nth(1)).toContainText(operator.name);
    await expect(history.nth(1)).toContainText("Import Runs: Active → Paused");

    await status.getByRole("button", { name: "Resume Feed Source" }).click();
    await expect(status).toContainText("Status: Active");
    await expect(history.nth(1)).toContainText("Feed Source resumed");
    expect(await runFeedSource("e2e-pause")).toMatchObject({ status: "succeeded", counts: { updated: 1 } });
    await page.goto(jacketUrl);
    await expect(offerRows(page).nth(1)).toContainText("£10.00");
  });

  test("editors can inspect Feed Sources but only operators can pause them; disabled sources never run", async ({
    page,
  }) => {
    expect(await runFeedSource("e2e-disabled")).toEqual({ status: "skipped", reason: "disabled" });
    await expect(runFeedSource("not-configured")).rejects.toThrow('No Feed Source "not-configured" is registered');

    await signInAsNewEditor(page);
    await consoleNavigation(page).getByRole("link", { name: "Feed ingestion" }).click();
    await expect(page.getByRole("row", { name: /E2E disabled feed/ })).toContainText("Disabled in configuration");
    await openFeedSource(page, "E2E pausable feed");
    await expect(page.getByRole("button", { name: /Pause Feed Source|Resume Feed Source/ })).toHaveCount(0);

    await page.getByRole("button", { name: "Sign out" }).click();
    await signInAsNewEditor(page, "operator");
    await expect(page.getByRole("link", { name: "Create a Product" })).toHaveCount(0);
    expect((await page.goto("/editor/products/new"))?.status()).toBe(403);
  });

  test("uncertain Product matches are flagged for editorial review instead of merged", async ({ page }) => {
    const suffix = randomUUID().slice(0, 8);
    const gtin = uniqueGtin();
    const slug = `fjell-ridge-insulated-jacket-${suffix}-slate`;
    await saveProduct({
      slug,
      brand: "Fjell",
      name: `Ridge Insulated Jacket ${suffix}`,
      gtin,
      variantAttributes: { Colour: "Slate" },
      categorySlug: "clothing",
    });
    const exact = feedRecord({ gtin, mpn: null, colour: "Slate", title: `Fjell Ridge Insulated Jacket ${suffix}` });
    const otherColour = harbourHomeRecord(exact, { colour: "Red", price: "70.00" });
    const sameTitle = feedRecord({ title: `Ridge Insulated Jacket ${suffix}`, mpn: null, price: "60.00" });
    const noIdentifiers = feedRecord({ gtin: null, mpn: null });
    await writeFeed("e2e-matching", [exact, otherColour, sameTitle, noIdentifiers]);

    expect(await runFeedSource("e2e-matching")).toMatchObject({
      status: "succeeded",
      counts: { created: 4, rejected: 0, held: 2 },
    });

    await page.goto(`/products/${slug}`);
    await expect(offerRows(page)).toHaveCount(2);
    await expect(offerRows(page).nth(1)).toContainText("Northgate Electricals");
    await expect(offerRows(page).nth(1)).toContainText("£89.50");

    await searchFor(page, `Fjell Ridge Insulated Jacket ${suffix}`);
    await expect(
      page.getByRole("link", { name: `Fjell Ridge Insulated Jacket ${suffix} – Slate`, exact: true }),
    ).toHaveCount(2);
    await openProductPage(page, noIdentifiers);
    await expect(page.getByText(noOffers)).toBeVisible();

    await signInAsNewEditor(page);
    await openFeedSource(page, "E2E matching feed");
    const held = page.getByRole("table", { name: "Imported offers not published" });
    const heldRow = (recordId: string) => held.getByRole("row").filter({ hasText: recordId });
    await expect(heldRow(`2002:${otherColour.id}`)).toContainText(
      `The Product match needs editorial review: Matched Fjell Ridge Insulated Jacket ${suffix} by GTIN, ` +
        "but Colour “Red” differs from “Slate”",
    );
    await expect(heldRow(`2001:${noIdentifiers.id}`)).toContainText(
      "The source record has no GTIN or MPN, so it can’t be matched to a Product exactly",
    );
    await heldRow(`2002:${otherColour.id}`).getByRole("link").click();
    await expect(page.getByRole("region", { name: "Product match" })).toContainText("Needs review");
    await expect(page.getByRole("region", { name: "Publication" })).toContainText("Draft");
  });

  test("offers failing the publication rules are stored unpublished with reasons; editor unpublishing sticks", async ({
    page,
  }) => {
    const offDomain = feedRecord({ link: "https://evil.example/p/1" });
    const unmapped = feedRecord({ category: "Garden > Hammocks" });
    const noRegions = feedRecord({ delivery_regions: [] });
    const fine = feedRecord({ price: "50.00" });
    await writeFeed("e2e-held", [offDomain, unmapped, noRegions, fine]);
    expect(await runFeedSource("e2e-held")).toMatchObject({ status: "succeeded", counts: { created: 4, held: 3 } });

    await openProductPage(page, offDomain);
    await expect(page.getByText(noOffers)).toBeVisible();

    await signInAsNewEditor(page);
    await openFeedSource(page, "E2E held offers feed");
    const held = page.getByRole("table", { name: "Imported offers not published" });
    const heldRow = (record: FeedRecord) => held.getByRole("row").filter({ hasText: record.id });
    await expect(held.getByRole("row")).toHaveCount(4);
    await expect(heldRow(offDomain)).toContainText(
      "The retailer product URL must be on an approved Northgate Electricals domain (northgate-electricals.example)",
    );
    await expect(heldRow(unmapped)).toContainText(
      "Partner category “Garden > Hammocks” is not mapped to a catalog category",
    );
    await expect(heldRow(noRegions)).toContainText("The source supplied no delivery regions");

    await page.goto("/editor");
    await page.getByRole("link", { name: listedName(fine) }).click();
    await page.getByRole("table", { name: "Retailer Offers for this Product" }).getByRole("link").first().click();
    await expect(page.getByRole("region", { name: "Publication" })).toContainText("Published");
    await expect(page.getByText("Imported from Feed Source")).toBeVisible();
    await page.getByRole("button", { name: "Unpublish offer" }).click();
    await expect(page.getByRole("region", { name: "Publication" })).toContainText("Unpublished");

    await writeFeed("e2e-held", [offDomain, unmapped, noRegions, { ...fine, price: "45.00" }]);
    expect(await runFeedSource("e2e-held")).toMatchObject({ status: "succeeded", counts: { updated: 1, held: 4 } });
    await page.reload();
    await expect(page.getByRole("region", { name: "Publication" })).toContainText("Unpublished");
    await expect(page.getByLabel("Price (£)", { exact: true })).toHaveValue("45.00");
    await openProductPage(page, fine);
    await expect(page.getByText(noOffers)).toBeVisible();
  });

  test("Feed ingestion console pages have no detectable WCAG 2.2 AA violations", async ({ page }) => {
    await writeFeed("e2e-console", [
      feedRecord(),
      feedRecord({ currency: "USD" }),
      feedRecord({ category: "Unmapped" }),
    ]);
    expect(await runFeedSource("e2e-console")).toMatchObject({ status: "succeeded", counts: { rejected: 1, held: 1 } });

    await signInAsNewEditor(page, "operator");
    await page.goto("/editor/ingestion");
    await expectNoAxeViolations(page);
    await openFeedSource(page, "E2E console feed");
    await expectNoAxeViolations(page);
    await openLatestRun(page, "E2E console feed");
    await expectNoAxeViolations(page);

    await writeRawFeed("e2e-console", "not json");
    expect(await runFeedSource("e2e-console")).toMatchObject({ status: "failed" });
    await openLatestRun(page, "E2E console feed");
    await expect(page.getByRole("alert").filter({ hasText: "This Import Run failed" })).toBeVisible();
    await expectNoAxeViolations(page);
  });
});

test.describe("Operating Feed Sources without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("an operator pauses and resumes a Feed Source", async ({ page }) => {
    await signInAsNewEditor(page, "operator");
    await openFeedSource(page, "E2E no-JavaScript feed");
    const status = page.getByRole("region", { name: "Status" });
    await status.getByRole("button", { name: "Pause Feed Source" }).click();
    await expect(status).toContainText("Status: Paused");
    expect(await runFeedSource("e2e-nojs")).toEqual({ status: "skipped", reason: "paused" });
    await status.getByRole("button", { name: "Resume Feed Source" }).click();
    await expect(status).toContainText("Status: Active");
  });
});
