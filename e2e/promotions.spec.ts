import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { closeDb } from "@/db/client";
import { runFeedSource } from "@/modules/ingestion";
import {
  exactName,
  feedRecord,
  harbourHomeRecord,
  importPriceHistory,
  writeFeed,
  type FeedRecord,
} from "./support/feeds";
import {
  addOffer,
  createProduct,
  daysFromToday,
  fillOfferForm,
  fillProductForm,
  uniqueGtin,
  uniqueProduct,
  validOffer,
} from "./support/console";
import { signInAsNewEditor } from "./support/editor";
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

const DAY_MS = 86_400_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString();
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Europe/London",
});

async function importRecords(key: string, records: FeedRecord[]) {
  await writeFeed(key, records);
  expect(await runFeedSource(key)).toMatchObject({ status: "succeeded", counts: { rejected: 0, held: 0 } });
}

async function openProductPage(page: Page, record: FeedRecord) {
  await openListedProduct(page, record);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(record.title);
}

function offerRow(page: Page, retailer: string) {
  return page.getByRole("table", { name: "Retailer offers" }).getByRole("row").filter({ hasText: retailer });
}

/** The labelled promotion component in an offer row, e.g. "Coupon Code" or "Retailer Cashback". */
function promotion(page: Page, retailer: string, label: string) {
  return offerRow(page, retailer).getByRole("group", { name: label });
}

test.describe("Coupon Codes", () => {
  test("a coupon is shown with its code and terms before the retailer link, and its verified saving as a price with the code", async ({
    page,
  }) => {
    const expiresAt = inDays(20);
    const jacket = feedRecord({
      price: "80.00",
      voucher_code: "TRAIL10",
      voucher_discount: "10%",
      voucher_minimum_spend: "50.00",
      voucher_eligibility: "all customers",
      voucher_terms: "One use per order",
      voucher_expires_at: expiresAt,
    });
    await importRecords("e2e-coupon", [jacket]);

    await openProductPage(page, jacket);
    const row = offerRow(page, "Northgate Electricals");
    await expect(row).toContainText("£80.00");
    await expect(row).toContainText("£72.00 with code TRAIL10");

    const coupon = promotion(page, "Northgate Electricals", "Coupon Code");
    await expect(coupon).toContainText("TRAIL10");
    await expect(coupon).toContainText("10% off");
    await expect(coupon).toContainText("Minimum spend £50.00");
    await expect(coupon).toContainText("Who can use it: Every shopper");
    await expect(coupon).toContainText("One use per order");
    await expect(coupon).toContainText(`Ends ${dateFormat.format(new Date(expiresAt))}`);
    await expect(coupon).toContainText("Saves £8.00 on this price");
    await expect(coupon).toContainText("E2E coupon feed");

    // Terms come before the click-through link in reading order.
    const text = await row.innerText();
    expect(text.indexOf("TRAIL10")).toBeLessThan(text.indexOf("View at Northgate Electricals"));
    await expectNoAxeViolations(page);
  });

  test("a code restricted to some shoppers is shown with its restriction but never counted as a saving", async ({
    page,
  }) => {
    const jacket = feedRecord({
      price: "80.00",
      voucher_code: "WELCOME15",
      voucher_discount: "15%",
      voucher_eligibility: "new customers",
    });
    await importRecords("e2e-coupon-restricted", [jacket]);

    await openProductPage(page, jacket);
    const row = offerRow(page, "Northgate Electricals");
    await expect(row).toContainText("£80.00");
    await expect(row).not.toContainText("with code WELCOME15");
    const coupon = promotion(page, "Northgate Electricals", "Coupon Code");
    await expect(coupon).toContainText("WELCOME15");
    await expect(coupon).toContainText("15% off");
    await expect(coupon).toContainText("Who can use it: New customers only");
    await expect(coupon).toContainText("Not counted as a saving");
    await expect(coupon).toContainText("Only some shoppers can use this code");
    await expect(coupon).not.toContainText("Saves £");
  });

  test("a code the source says combines with the reduced price is counted into a price with the code and a total saving", async ({
    page,
  }) => {
    // Clothing's PROVISIONAL Deal Rule (15% and £5.00) is met by the price drop alone.
    const jacket = feedRecord({
      voucher_code: "EXTRA10",
      voucher_discount: "10%",
      voucher_eligibility: "everyone",
      voucher_stackable: "yes",
    });
    await importPriceHistory("e2e-coupon-combined", [{ record: jacket, wasPrice: "100.00", price: "80.00" }]);

    await openProductPage(page, jacket);
    const row = offerRow(page, "Northgate Electricals");
    await expect(row.getByText("Deal", { exact: true })).toBeVisible();
    await expect(row).toContainText("Save £20.00 (20%)");
    await expect(row).toContainText("£72.00 with code EXTRA10");
    await expect(row).toContainText("With code EXTRA10: save £28.00 (28%) against the comparison price");
    const coupon = promotion(page, "Northgate Electricals", "Coupon Code");
    await expect(coupon).toContainText("Can be combined with other offers: Yes, the source says so");
    await expect(coupon).toContainText("Saves £8.00 on this price");
    await expectNoAxeViolations(page);
  });

  test("a code that isn't confirmed to combine with a Deal's reduced price is shown separately, not counted", async ({
    page,
  }) => {
    const jacket = feedRecord({
      voucher_code: "SALE5",
      voucher_discount: "5.00",
      voucher_eligibility: "everyone",
      voucher_stackable: "no",
      voucher_terms: "Not valid with other offers",
    });
    await importPriceHistory("e2e-coupon-separate", [{ record: jacket, wasPrice: "100.00", price: "80.00" }]);

    await openProductPage(page, jacket);
    const row = offerRow(page, "Northgate Electricals");
    await expect(row.getByText("Deal", { exact: true })).toBeVisible();
    await expect(row).toContainText("Save £20.00 (20%)");
    await expect(row).not.toContainText("with code SALE5");
    await expect(row).not.toContainText("With code SALE5");
    const coupon = promotion(page, "Northgate Electricals", "Coupon Code");
    await expect(coupon).toContainText("£5.00 off with the code");
    await expect(coupon).toContainText("Can be combined with other offers: No, the source says not");
    await expect(coupon).toContainText("Terms: Not valid with other offers");
    await expect(coupon).toContainText(
      "The source doesn’t confirm the code can be combined with the reduction already in this price",
    );
  });
});

test.describe("Retailer Cashback", () => {
  test("cashback is shown separately with its terms and never reduces the price or makes a Deal", async ({ page }) => {
    // A 5.9% price drop is below Clothing's PROVISIONAL Deal Rule (15% and £5.00);
    // £30.00 cashback would clear it if it were ever counted.
    const expiresAt = inDays(10);
    const jacket = feedRecord({
      cashback: "30.00",
      cashback_eligibility: "UK residents aged 18 or over",
      cashback_redemption: "Claim online within 30 days of delivery; paid by bank transfer within 60 days",
      cashback_expires_at: expiresAt,
    });
    await importPriceHistory("e2e-cashback", [{ record: jacket, wasPrice: "85.00", price: "80.00" }]);

    await searchFor(page, exactName(jacket));
    await expect(page.getByRole("list", { name: "Deals" })).toHaveCount(0);
    await openProductPage(page, jacket);
    const row = offerRow(page, "Northgate Electricals");
    await expect(row).toContainText("£80.00");
    await expect(row.getByText("Deal", { exact: true })).toHaveCount(0);
    await expect(row).not.toContainText("Save £");
    await expect(row).not.toContainText("£50.00");

    const cashback = promotion(page, "Northgate Electricals", "Retailer Cashback");
    await expect(cashback).toContainText("£30.00 back from Northgate Electricals");
    await expect(cashback).toContainText("Paid after you buy; not taken off the price");
    await expect(cashback).toContainText("Who can claim: UK residents aged 18 or over");
    await expect(cashback).toContainText(
      "How to claim: Claim online within 30 days of delivery; paid by bank transfer within 60 days",
    );
    await expect(cashback).toContainText(`Ends ${dateFormat.format(new Date(expiresAt))}`);
    const text = await row.innerText();
    expect(text.indexOf("Retailer Cashback")).toBeLessThan(text.indexOf("View at Northgate Electricals"));
    await expectNoAxeViolations(page);
  });
});

test.describe("Uncertain promotion data", () => {
  test("terms that can't be verified are shown as stated or unknown, never as a saving, and ended ones are omitted", async ({
    page,
  }) => {
    const jacket = feedRecord({
      price: "80.00",
      promotion: "Extra 20% off selected lines this weekend",
      voucher_code: "MYSTERY",
      cashback: "10.00",
    });
    const sameJacket = harbourHomeRecord(jacket, {
      price: "82.00",
      promotion: null,
      voucher_code: "OLDCODE",
      voucher_discount: "10%",
      voucher_eligibility: "everyone",
      voucher_expires_at: inDays(-2),
      cashback: "5.00",
      cashback_expires_at: inDays(-2),
    });
    await importRecords("e2e-promotion-unknown", [jacket, sameJacket]);

    await openProductPage(page, jacket);
    const row = offerRow(page, "Northgate Electricals");
    await expect(row).toContainText("£80.00");
    await expect(row).not.toContainText("with code MYSTERY");
    const stated = promotion(page, "Northgate Electricals", "Retailer’s stated terms");
    await expect(stated).toContainText("Extra 20% off selected lines this weekend");
    await expect(stated).toContainText("As stated by the source; not checked by us or counted as a saving");

    const coupon = promotion(page, "Northgate Electricals", "Coupon Code");
    await expect(coupon).toContainText("MYSTERY");
    await expect(coupon).toContainText("Reduction not stated");
    await expect(coupon).toContainText("Who can use it: Not stated");
    await expect(coupon).toContainText("Can be combined with other offers: Not stated");
    await expect(coupon).toContainText("The source doesn’t say who can use this code");
    await expect(coupon).not.toContainText("Saves £");

    const cashback = promotion(page, "Northgate Electricals", "Retailer Cashback");
    await expect(cashback).toContainText("£10.00 back from Northgate Electricals");
    await expect(cashback).toContainText("Who can claim: Not stated");
    await expect(cashback).toContainText("How to claim: Not supplied by the source");

    const ended = offerRow(page, "Harbour Home");
    await expect(ended).toContainText("£82.00");
    await expect(ended).not.toContainText("OLDCODE");
    await expect(ended).not.toContainText("Retailer Cashback");
    await expectNoAxeViolations(page);
  });
});

test.describe("Bundles", () => {
  test("a Bundle is its own offer showing its contents, compared only with its own price history, and listed separately on its items' pages", async ({
    page,
  }) => {
    const jacket = feedRecord({ price: "60.00" });
    const beanie = feedRecord({ title: `Ridge Beanie ${randomUUID().slice(0, 8)}`, price: "25.00" });
    // Bought separately the items cost £145.00; the Bundle's own price fell from £150.00 to £120.00.
    const bundle = feedRecord({
      title: `Ridge Winter Bundle ${randomUUID().slice(0, 8)}`,
      bundle_items: [
        { gtin: jacket.gtin!, quantity: 2 },
        { gtin: beanie.gtin!, quantity: 1 },
      ],
    });
    await importPriceHistory("e2e-bundle", [
      { record: jacket, wasPrice: "60.00", price: "60.00" },
      { record: beanie, wasPrice: "25.00", price: "25.00" },
      { record: bundle, wasPrice: "150.00", price: "120.00" },
    ]);

    await openProductPage(page, bundle);
    await expect(page.getByText("Bundle", { exact: true }).first()).toBeVisible();
    const contents = page.getByRole("region", { name: "Bundle contents" });
    await expect(contents.getByRole("listitem")).toHaveText([
      new RegExp(`^2 × Fjell ${jacket.title}`),
      new RegExp(`^1 × Fjell ${beanie.title}`),
    ]);
    await expect(contents).toContainText("compared only with this Bundle’s own prices");
    const row = offerRow(page, "Northgate Electricals");
    await expect(row.getByText("Deal", { exact: true })).toBeVisible();
    await expect(row).toContainText("Save £30.00 (20%)");
    await expect(row).toContainText("Comparison price £150.00");
    await expect(row).not.toContainText("£145.00");
    await expectNoAxeViolations(page);

    await contents.getByRole("link", { name: new RegExp(`Fjell ${jacket.title}`) }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText(jacket.title);
    // The Bundle isn't merged into the jacket's own comparison.
    await expect(page.getByRole("table", { name: "Retailer offers" }).getByRole("row")).toHaveCount(2);
    await expect(offerRow(page, "Northgate Electricals")).toContainText("£60.00");
    const bundles = page.getByRole("region", { name: "Bundles that include this product" });
    const listed = bundles.getByRole("article");
    await expect(listed).toHaveCount(1);
    await expect(listed.getByText("Bundle", { exact: true })).toBeVisible();
    await expect(listed).toContainText(`Includes 2 × Fjell ${jacket.title}`);
    await expect(listed).toContainText("From £120.00");
    await listed.getByRole("link", { name: new RegExp(bundle.title) }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText(bundle.title);
    await expectNoAxeViolations(page);
  });
});

test.describe("Promotions in Deal listings", () => {
  test("Deal cards label a Coupon Code, Retailer Cashback and a Bundle in text, with the price unchanged", async ({
    page,
  }) => {
    const brand = `pz${randomUUID().replaceAll("-", "").slice(0, 7)}`;
    const jacket = feedRecord({
      brand,
      title: "Promo Jacket",
      voucher_code: "EXTRA10",
      voucher_discount: "10%",
      voucher_eligibility: "everyone",
      voucher_stackable: "yes",
      cashback: "10.00",
    });
    const beanie = feedRecord({ brand, title: "Promo Beanie" });
    const bundle = feedRecord({
      brand,
      title: "Promo Bundle",
      bundle_items: [
        { gtin: jacket.gtin!, quantity: 1 },
        { gtin: beanie.gtin!, quantity: 2 },
      ],
    });
    await importPriceHistory("e2e-promotion-listing", [
      { record: jacket, wasPrice: "100.00", price: "80.00" },
      { record: beanie, wasPrice: "20.00", price: "20.00" },
      { record: bundle, wasPrice: "150.00", price: "120.00", droppedDaysAgo: 1 },
    ]);

    await searchFor(page, brand);
    const cards = page.getByRole("list", { name: "Deals" }).getByRole("article");
    await expect(cards).toHaveCount(2);
    const jacketCard = cards.filter({ has: page.getByRole("heading", { name: /Promo Jacket/ }) });
    await expect(jacketCard).toContainText("£80.00");
    await expect(jacketCard).toContainText("Save £20.00 (20%)");
    await expect(jacketCard).toContainText("Coupon Code EXTRA10: £72.00 with the code");
    await expect(jacketCard).toContainText("Retailer Cashback: £10.00 back, paid after you buy");
    const bundleCard = cards.filter({ has: page.getByRole("heading", { name: /Promo Bundle/ }) });
    await expect(bundleCard.getByText("Bundle", { exact: true })).toBeVisible();
    await expect(bundleCard).toContainText(`Includes 1 × ${brand} Promo Jacket`);
    await expect(bundleCard).toContainText(`2 × ${brand} Promo Beanie`);
    await expect(bundleCard).toContainText("Save £30.00 (20%)");
    await expectNoAxeViolations(page);
  });
});

test.describe("Promotions in the editor console", () => {
  test("an editor adds and corrects a Coupon Code and Retailer Cashback, validated on the server and audited", async ({
    page,
  }) => {
    await signInAsNewEditor(page);
    await createProduct(page, uniqueProduct());
    await page.getByRole("link", { name: "Add a Retailer Offer" }).click();
    await fillOfferForm(page, validOffer({ price: "89.50" }));
    await page.getByLabel("Reduction with the code").fill("ten percent");
    await page.getByLabel("Who can use the code").selectOption({ label: "Only some shoppers (describe below)" });
    await page.getByLabel("How to claim").fill("Claim within 30 days");
    await page.getByRole("button", { name: "Save Retailer Offer" }).click();

    await expect(page.locator(":focus")).toContainText("There is a problem");
    await expect(page.getByLabel("Coupon code")).toHaveAccessibleDescription(/Enter the coupon code/);
    await expect(page.getByLabel("Reduction with the code")).toHaveAccessibleDescription(
      /Enter the reduction as an amount like 5.00 or a whole percentage like 10%/,
    );
    await expect(page.getByLabel("Restriction", { exact: true })).toHaveAccessibleDescription(/Describe which shoppers can use the code/);
    await expect(page.getByLabel("Coupon source")).toHaveAccessibleDescription(/Enter where the coupon code was stated/);
    await expect(page.getByLabel("Cashback amount")).toHaveAccessibleDescription(/Enter the cashback amount/);
    await expect(page.getByLabel("Cashback source")).toHaveAccessibleDescription(/Enter where the cashback was stated/);
    await expect(page.getByLabel("How to claim")).toHaveValue("Claim within 30 days");
    await expectNoAxeViolations(page);

    await page.getByLabel("Coupon code").fill("WELCOME5");
    await page.getByLabel("Reduction with the code").fill("5.00");
    await page.getByLabel("Minimum spend (£)").fill("50.00");
    await page.getByLabel("Restriction", { exact: true }).fill("New customers only");
    await page.getByLabel("Coupon terms").fill("One use per customer");
    await page.getByLabel("Code ends on").fill(daysFromToday(10));
    await page.getByLabel("Coupon source").fill("Retailer offers page");
    await page.getByLabel("Cashback amount").fill("15.00");
    await page.getByLabel("Who can claim").fill("Account holders");
    await page.getByLabel("Cashback source").fill("Retailer cashback page");
    await page.getByRole("button", { name: "Save Retailer Offer" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Retailer Offer from Northgate Electricals");
    await page.getByRole("button", { name: "Publish offer" }).click();
    await expect(page.getByRole("region", { name: "Publication" })).toContainText("Published");
    const offerUrl = page.url();
    const publicUrl = (await page.getByRole("link", { name: "View public Product page" }).getAttribute("href"))!;

    await page.goto(publicUrl);
    const row = offerRow(page, "Northgate Electricals");
    await expect(row).toContainText("£89.50");
    await expect(row).not.toContainText("with code WELCOME5");
    const coupon = promotion(page, "Northgate Electricals", "Coupon Code");
    await expect(coupon).toContainText("WELCOME5");
    await expect(coupon).toContainText("£5.00 off with the code");
    await expect(coupon).toContainText("Who can use it: New customers only");
    await expect(coupon).toContainText("Source: Retailer offers page");
    const cashback = promotion(page, "Northgate Electricals", "Retailer Cashback");
    await expect(cashback).toContainText("£15.00 back from Northgate Electricals");
    await expect(cashback).toContainText("How to claim: Claim within 30 days");

    await page.goto(offerUrl);
    await page.getByLabel("Who can use the code").selectOption({ label: "Every shopper" });
    await page.getByLabel("Restriction", { exact: true }).fill("");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("status")).toContainText("Changes saved");
    const history = page.getByRole("table", { name: "Audit history" }).getByRole("row");
    await expect(history.nth(1)).toContainText("Updated");
    await expect(history.nth(1)).toContainText("Coupon Code: WELCOME5: £5.00 off; minimum spend £50.00; New customers only");
    await expect(history.nth(1)).toContainText("→ WELCOME5: £5.00 off; minimum spend £50.00; Every shopper");
    await expect(history.nth(1)).not.toContainText("Retailer Cashback");

    // Saving again without changes records a check, not a change.
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("status")).toContainText("Changes saved");
    await expect(history.nth(1)).toContainText("Checked, no changes");
    await expect(history.filter({ hasText: "Created" })).toContainText("Retailer Cashback: None → £15.00 back");

    await page.goto(publicUrl);
    await expect(offerRow(page, "Northgate Electricals")).toContainText("£84.50 with code WELCOME5");
  });
});

test.describe("Bundles from a Feed Source", () => {
  test("a Bundle listed before its items is held until they are imported, and an item can't become a Bundle", async ({
    page,
  }) => {
    const jacket = feedRecord({ price: "60.00" });
    const beanie = feedRecord({ title: `Ridge Beanie ${randomUUID().slice(0, 8)}`, price: "25.00" });
    const bundle = feedRecord({
      title: `Ridge Twin Bundle ${randomUUID().slice(0, 8)}`,
      price: "130.00",
      bundle_items: [{ gtin: jacket.gtin!, quantity: 2 }, { gtin: beanie.gtin! }],
    });
    const sameBundle = harbourHomeRecord(bundle, { price: "128.00" });

    await writeFeed("e2e-bundle-held", [bundle, sameBundle]);
    expect(await runFeedSource("e2e-bundle-held")).toMatchObject({ status: "succeeded", counts: { held: 2 } });
    await importRecords("e2e-bundle-held", [jacket, beanie, bundle, sameBundle]);

    await openProductPage(page, bundle);
    await expect(page.getByRole("region", { name: "Bundle contents" }).getByRole("listitem")).toHaveCount(2);
    await expect(page.getByRole("table", { name: "Retailer offers" }).getByRole("row")).toHaveCount(3);

    await writeFeed("e2e-bundle-held", [
      { ...jacket, bundle_items: [{ gtin: beanie.gtin!, quantity: 2 }] },
      beanie,
      bundle,
      sameBundle,
    ]);
    expect(await runFeedSource("e2e-bundle-held")).toMatchObject({ status: "succeeded", counts: { held: 1 } });
    await page.goto(page.url());
    await page.getByRole("region", { name: "Bundle contents" }).getByRole("link").first().click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText(jacket.title);
    await expect(page.getByRole("region", { name: "Bundle contents" })).toHaveCount(0);
  });
});

test.describe("Bundles in the editor console", () => {
  test("an editor records a Bundle's contents, validated on the server and audited, and it is listed on its items' pages", async ({
    page,
  }) => {
    await signInAsNewEditor(page);
    const jacket = uniqueProduct();
    const jacketUrl = await createProduct(page, jacket);
    await addOffer(page, validOffer({ price: "60.00" }));
    await page.getByRole("button", { name: "Publish offer" }).click();
    await expect(page.getByRole("region", { name: "Publication" })).toContainText("Published");
    const jacketPublicUrl = (await page.getByRole("link", { name: "View public Product page" }).getAttribute("href"))!;
    const gloves = uniqueProduct({ name: `Trail Gloves ${randomUUID().slice(0, 8)}` });
    await createProduct(page, gloves);
    const bundle = uniqueProduct({ name: `Trail Winter Bundle ${randomUUID().slice(0, 8)}` });

    await page.goto("/editor/products/new");
    await fillProductForm(page, bundle);
    const missingGtin = uniqueGtin();
    await page.getByLabel("Bundle contents").fill(`2 × ${jacket.gtin}\nthree gloves\n1 × ${missingGtin}`);
    await page.getByRole("button", { name: "Create Product" }).click();
    await expect(page.locator(":focus")).toContainText("There is a problem");
    await expect(page.getByLabel("Bundle contents")).toHaveAccessibleDescription(
      new RegExp(`Line 2: enter a quantity and a GTIN.*Line 3: no Product has GTIN ${missingGtin}`),
    );
    await expectNoAxeViolations(page);

    await page.getByLabel("Bundle contents").fill(`2 × ${jacket.gtin}\n1 x ${gloves.gtin}`);
    await page.getByRole("button", { name: "Create Product" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${bundle.brand} ${bundle.name}`);
    const created = page.getByRole("table", { name: "Audit history" }).getByRole("row").filter({ hasText: "Created" });
    await expect(created).toContainText(`Bundle contents: None → 2 × ${jacket.brand} ${jacket.name}`);
    await expect(created).toContainText(`1 × ${gloves.brand} ${gloves.name}`);
    await addOffer(page, validOffer({ price: "99.00" }));
    await page.getByRole("button", { name: "Publish offer" }).click();
    await expect(page.getByRole("region", { name: "Publication" })).toContainText("Published");

    await page.goto(jacketPublicUrl);
    const listed = page.getByRole("region", { name: "Bundles that include this product" }).getByRole("article");
    await expect(listed).toContainText(bundle.name);
    await expect(listed).toContainText("From £99.00");
    await listed.getByRole("link").click();
    await expect(page.getByRole("region", { name: "Bundle contents" }).getByRole("listitem")).toHaveText([
      new RegExp(`^2 × ${jacket.brand} ${jacket.name}`),
      new RegExp(`^1 × ${gloves.brand} ${gloves.name}`),
    ]);

    // An item of a Bundle can't itself become a Bundle.
    await page.goto(jacketUrl);
    await page.getByLabel("Bundle contents").fill(`2 × ${gloves.gtin}`);
    await page.getByRole("button", { name: "Save Product" }).click();
    await expect(page.getByLabel("Bundle contents")).toHaveAccessibleDescription(
      /This Product is included in a Bundle, so it can’t be one/,
    );
  });
});
