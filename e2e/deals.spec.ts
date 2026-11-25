import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { closeDb } from "@/db/client";
import { runFeedSource } from "@/modules/ingestion";
import { addOffer, createProduct, daysFromToday, uniqueProduct, validOffer } from "./support/console";
import { signInAsNewEditor } from "./support/editor";
import { feedRecord, writeFeed, type FeedRecord } from "./support/feeds";
import { openListedProduct } from "./support/search";

// Deal Rules come from config/deal-rules.provisional.json (set by playwright.config.ts):
// Clothing inherits Fashion's PROVISIONAL rule of at least 15% and £5.00, with a
// comparison price held for 14 of the last 90 days.

test.afterAll(async () => {
  await closeDb();
});

const DAY_MS = 86_400_000;
const evidenceDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Europe/London",
});

/**
 * Seeds Price Observations through real Import Runs at past times: the record
 * at `price` once a day from `fromDaysAgo` to `toDaysAgo` days before `base`.
 */
async function observeDaily(key: string, record: FeedRecord, base: number, fromDaysAgo: number, toDaysAgo: number) {
  await writeFeed(key, [record]);
  for (let days = fromDaysAgo; days >= toDaysAgo; days--) {
    const result = await runFeedSource(key, { now: new Date(base - days * DAY_MS) });
    expect(result).toMatchObject({ status: "succeeded", counts: { rejected: 0, held: 0 } });
  }
}

async function openProductPage(page: Page, record: FeedRecord) {
  await openListedProduct(page, record);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(record.title);
}

function offerRow(page: Page, retailer: string) {
  return page.getByRole("table", { name: "Retailer offers" }).getByRole("row").filter({ hasText: retailer });
}

/** No Deal or saving is claimed; the source's own promotion text, shown in its labelled group, isn't a claim. */
async function expectNoSavingsClaim(page: Page, retailer: string, comparisonPrice: string) {
  const row = offerRow(page, retailer);
  const claims = row.getByRole("cell").filter({ hasNot: page.getByRole("group") });
  await expect(row.getByText("Deal", { exact: true })).toHaveCount(0);
  await expect(claims.filter({ hasText: "Save £" })).toHaveCount(0);
  await expect(row).not.toContainText(comparisonPrice);
  await expect(row.locator("del, s")).toHaveCount(0);
}

test.describe("Deals on the Product page", () => {
  test("a price below one the platform observed for weeks is a Deal with its evidence and saving", async ({
    page,
  }) => {
    const base = Date.now();
    const jacket = feedRecord({ price: "100.00" });
    await observeDaily("e2e-deal-history", jacket, base, 20, 5);
    await writeFeed("e2e-deal-history", [{ ...jacket, price: "80.00" }]);
    expect(await runFeedSource("e2e-deal-history")).toMatchObject({ status: "succeeded", counts: { updated: 1 } });

    await openProductPage(page, jacket);
    const row = offerRow(page, "Northgate Electricals");
    await expect(row.getByText("Deal", { exact: true })).toBeVisible();
    await expect(row).toContainText("£80.00");
    await expect(row).toContainText("Save £20.00 (20%)");
    await expect(row).toContainText("Comparison price £100.00");
    const observed = evidenceDate.formatRange(new Date(base - 20 * DAY_MS), new Date(base - 5 * DAY_MS));
    await expect(row).toContainText(`Price observed at £100.00 from ${observed}`);
    await expect(row).toContainText("Current price verified");
    await expect(row.locator("del, s")).toHaveCount(0);

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test("a feed's was price alone is not evidence, so the offer shows its current price only", async ({ page }) => {
    // The pilot fixture feed lists Northgate's earbuds at £79.99, "was £99.99", with promotion terms.
    await page.goto("/products/lumio-pulse-wireless-earbuds-white");

    await expect(offerRow(page, "Northgate Electricals")).toContainText("£79.99");
    await expectNoSavingsClaim(page, "Northgate Electricals", "£99.99");
  });

  test("a reduced price last observed more than 24 hours ago makes no savings claim", async ({ page }) => {
    const base = Date.now();
    const jacket = feedRecord({ price: "100.00" });
    await observeDaily("e2e-deal-stale", jacket, base, 20, 5);
    await writeFeed("e2e-deal-stale", [{ ...jacket, price: "80.00" }]);
    expect(await runFeedSource("e2e-deal-stale", { now: new Date(base - 2 * DAY_MS) })).toMatchObject({
      status: "succeeded",
    });

    await openProductPage(page, jacket);
    await expect(offerRow(page, "Northgate Electricals")).toContainText("£80.00");
    await expectNoSavingsClaim(page, "Northgate Electricals", "£100.00");
  });

  test("an editor's evidenced comparison price makes a Deal while the saving meets the threshold", async ({
    page,
  }) => {
    await signInAsNewEditor(page);
    const product = uniqueProduct({ category: "Clothing" });
    await createProduct(page, product);
    const observedOn = daysFromToday(-3);
    await addOffer(
      page,
      validOffer({
        price: "80.00",
        comparisonPrice: "100.00",
        comparisonPriceSource: "Retailer price history page",
        comparisonPriceObservedAt: `${observedOn}T10:15`,
        purchaseConditions: "Sale ends Sunday",
      }),
    );
    await page.getByRole("button", { name: "Publish offer" }).click();
    await expect(page.getByRole("region", { name: "Publication" })).toContainText("Published");
    const offerUrl = page.url();
    const publicUrl = await page.getByRole("link", { name: "View public Product page" }).getAttribute("href");

    await page.goto(publicUrl!);
    const row = offerRow(page, "Northgate Electricals");
    await expect(row.getByText("Deal", { exact: true })).toBeVisible();
    await expect(row).toContainText("Save £20.00 (20%)");
    const evidencedOn = evidenceDate.format(new Date(`${observedOn}T12:00:00Z`));
    await expect(row).toContainText(
      `Retailer price of £100.00 evidenced on ${evidencedOn} (source: Retailer price history page)`,
    );

    // The claim follows the latest observed price: £90.00 saves only 10%, below the threshold.
    await page.goto(offerUrl);
    await page.getByLabel("Price (£)", { exact: true }).fill("90.00");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("status")).toContainText("Changes saved");

    await page.goto(publicUrl!);
    await expect(offerRow(page, "Northgate Electricals")).toContainText("£90.00");
    await expectNoSavingsClaim(page, "Northgate Electricals", "£100.00");
  });
});
