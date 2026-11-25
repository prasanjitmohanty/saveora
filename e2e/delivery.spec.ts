import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { closeDb } from "@/db/client";
import { runFeedSource } from "@/modules/ingestion";
import { createProduct, fillDelivery, fillOfferForm, uniqueProduct, validOffer } from "./support/console";
import { signInAsNewEditor } from "./support/editor";
import { feedRecord, harbourHomeRecord, importPriceHistory, writeFeed, type FeedRecord } from "./support/feeds";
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

async function importRecords(key: string, records: FeedRecord[]) {
  await writeFeed(key, records);
  expect(await runFeedSource(key)).toMatchObject({ status: "succeeded", counts: { rejected: 0, held: 0 } });
}

function offerRow(page: Page, retailer: string) {
  return page.getByRole("table", { name: "Retailer offers" }).getByRole("row").filter({ hasText: retailer });
}

/** The same Product offered by Canny Outfitters (advertiser 2003). */
function cannyRecord(product: FeedRecord, overrides: Partial<FeedRecord> = {}): FeedRecord {
  const suffix = randomUUID().slice(0, 8);
  return {
    ...product,
    id: `CO-${suffix}`,
    advertiser_id: "2003",
    link: `https://canny-outfitters.example/p/${suffix}`,
    tracking_link: `https://track.fixture-network.example/c?id=CO-${suffix}`,
    ...overrides,
  };
}

/**
 * One Product from three retailers, with delivery as each feed stated it:
 *   Northgate  £80.00  UK-wide, free delivery, price includes VAT
 *   Harbour    £75.00  England and Wales at £3.99, not Scotland, Northern Ireland unknown; price excludes VAT
 *   Canny      £85.00  UK-wide, charge unknown (restriction text it can't read), VAT not stated
 */
function regionalProduct() {
  const northgate = feedRecord({
    category: "Audio",
    price: "80.00",
    delivery_regions: ["UK"],
    delivery_cost: "0.00",
    vat_basis: "inc VAT",
  });
  const harbour = harbourHomeRecord(northgate, {
    price: "75.00",
    delivery_regions: ["england", "wales"],
    delivery_excluded_regions: ["scotland"],
    delivery_cost: "3.99",
    vat_basis: "ex VAT",
  });
  const canny = cannyRecord(northgate, {
    price: "85.00",
    delivery_regions: "UK",
    delivery_cost: "4.99",
    delivery_restrictions: "Highlands and islands surcharge applies",
    vat_basis: null,
  });
  return { northgate, harbour, canny };
}

test.describe("Delivery and price on a Product page", () => {
  test("each offer shows where it delivers, its known charges, restrictions and VAT basis as its source stated them", async ({
    page,
  }) => {
    const { northgate, harbour, canny } = regionalProduct();
    await importRecords("e2e-delivery", [northgate, harbour, canny]);
    await openListedProduct(page, northgate);

    const table = page.getByRole("table", { name: "Retailer offers" });
    await expect(table.getByRole("columnheader", { name: "Delivery" })).toBeVisible();

    const nationwide = offerRow(page, "Northgate Electricals");
    await expect(nationwide).toContainText("£80.00");
    await expect(nationwide).toContainText("Includes VAT");
    await expect(nationwide).toContainText("Delivers across the UK");
    await expect(nationwide).toContainText("Free delivery across the UK");

    const restricted = offerRow(page, "Harbour Home");
    await expect(restricted).toContainText("£75.00");
    await expect(restricted).toContainText("Excludes VAT");
    await expect(restricted).toContainText(
      "Delivers to England and Wales · Doesn’t deliver to Scotland · Northern Ireland not confirmed",
    );
    await expect(restricted).toContainText("£3.99 delivery to England and Wales");

    const unknownCharge = offerRow(page, "Canny Outfitters");
    await expect(unknownCharge).toContainText("£85.00");
    await expect(unknownCharge).not.toContainText("VAT");
    await expect(unknownCharge).toContainText("Delivers across the UK");
    await expect(unknownCharge).toContainText(
      "Delivery charge not stated for England, Scotland, Wales and Northern Ireland",
    );
    await expect(unknownCharge.getByRole("group", { name: "Retailer’s delivery restrictions" })).toContainText(
      "Highlands and islands surcharge applies",
    );

    // Without a chosen nation there is no delivered total.
    await expect(table).not.toContainText("delivered to");
    await expectNoAxeViolations(page);

    await page.goto(`${page.url()}?region=wales`);
    await expect(table).toContainText("£78.99 delivered to Wales");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, follow");
    await expectNoAxeViolations(page);
  });
});

test.describe("Choosing a delivery nation on a Product page", () => {
  test.use({ javaScriptEnabled: false });

  test("shows delivery to that nation and a delivered total only where the offer delivers and the charge is known", async ({
    page,
    context,
  }) => {
    const { northgate, harbour, canny } = regionalProduct();
    await importRecords("e2e-delivery-nation", [northgate, harbour, canny]);
    await openListedProduct(page, northgate);
    const rows = page.getByRole("table", { name: "Retailer offers" }).getByRole("row");
    const nationForm = page.getByRole("form", { name: "Delivery nation" });
    const choose = async (nation: string) => {
      await nationForm.getByLabel("Your delivery nation").selectOption({ label: nation });
      await nationForm.getByRole("button", { name: "Show delivery" }).click();
    };

    await expect(nationForm.getByLabel("Your delivery nation")).toHaveAccessibleDescription(/We don’t detect your location/);
    await choose("Scotland");
    await expect(page).toHaveURL(/[?&]region=scotland/);
    await expect(nationForm.getByLabel("Your delivery nation")).toHaveValue("scotland");
    await expect(page.getByRole("columnheader", { name: "Delivered to Scotland" })).toBeVisible();
    // Offers that deliver to Scotland come first, cheapest first; the one that doesn't is listed last.
    await expect(rows.nth(1)).toContainText("Northgate Electricals");
    await expect(rows.nth(1)).toContainText("Free delivery to Scotland");
    await expect(rows.nth(1)).toContainText("£80.00 delivered to Scotland");
    await expect(rows.nth(2)).toContainText("Canny Outfitters");
    await expect(rows.nth(2)).toContainText("Delivers to Scotland – delivery charge not stated");
    await expect(rows.nth(2)).toContainText("No delivered total: delivery charge not stated");
    await expect(rows.nth(3)).toContainText("Harbour Home");
    await expect(rows.nth(3)).toContainText("Doesn’t deliver to Scotland");
    await expect(rows.nth(3)).not.toContainText("delivered to Scotland");

    await choose("Wales");
    await expect(rows.nth(1)).toContainText("Harbour Home");
    await expect(rows.nth(1)).toContainText("£3.99 delivery to Wales");
    await expect(rows.nth(1)).toContainText("£78.99 delivered to Wales");
    await expect(rows.nth(1)).toContainText("Excludes VAT");
    await expect(rows.nth(2)).toContainText("Northgate Electricals");

    await choose("Northern Ireland");
    await expect(rows.nth(3)).toContainText("Harbour Home");
    await expect(rows.nth(3)).toContainText("Delivery to Northern Ireland not confirmed");
    await expect(rows.nth(3)).not.toContainText("delivered to Northern Ireland");

    // The choice lives only in the address: nothing is stored on the shopper's device.
    expect(await context.cookies()).toEqual([]);
  });
});

test.describe("Finding Deals that deliver to a chosen nation", () => {
  test("lists only Deals confirmed to deliver there, with delivered totals that never change the ranking, and keeps the nation across pages", async ({
    page,
    context,
  }) => {
    test.setTimeout(90_000);
    const brand = `rg${randomUUID().replaceAll("-", "").slice(0, 7)}`;
    const record = (title: string, overrides: Partial<FeedRecord> = {}) =>
      feedRecord({ brand, title, mpn: `${brand}-${randomUUID().slice(0, 4)}`, category: "Audio", ...overrides });
    const speaker = record("Coast Speaker", { delivery_regions: "UK", delivery_cost: "0.00" });
    const speakerNoScotland = harbourHomeRecord(speaker, {
      delivery_regions: ["england", "wales"],
      delivery_excluded_regions: ["scotland"],
    });
    // Not at Canny Outfitters: the search suite expects that retailer's page to list only its own Deals.
    const radio = record("Coast Radio", { delivery_regions: ["england"] });
    const lamp = record("Coast Lamp", {
      delivery_regions: "UK",
      delivery_costs: { england: "0", scotland: "25.00", wales: "0", northern_ireland: "0" },
    });
    await importPriceHistory("e2e-delivery-deals", [
      { record: speaker, wasPrice: "100.00", price: "80.00" },
      { record: speakerNoScotland, wasPrice: "100.00", price: "70.00" },
      { record: radio, wasPrice: "100.00", price: "75.00" },
      { record: lamp, wasPrice: "100.00", price: "60.00" },
    ]);
    const cards = page.getByRole("list", { name: "Deals" }).getByRole("article");
    const card = (title: string, retailer: string) => cards.filter({ hasText: `${brand} ${title}` }).filter({ hasText: retailer });
    const filters = page.getByRole("form", { name: "Filter and sort Deals" });

    await searchFor(page, brand);
    await expect(cards).toHaveCount(4);
    await expect(card("Coast Radio", "Northgate Electricals")).toContainText(
      "Delivers to England · Scotland, Wales and Northern Ireland not confirmed",
    );
    await expect(card("Coast Speaker", "Harbour Home")).toContainText(
      "Delivers to England and Wales · Doesn’t deliver to Scotland · Northern Ireland not confirmed",
    );
    await expect(page.getByRole("list", { name: "Deals" })).not.toContainText("delivered to");

    await filters.getByLabel("Delivers to").selectOption({ label: "Scotland" });
    await filters.getByLabel("Sort by").selectOption({ label: "Biggest verified saving" });
    await filters.getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/region=scotland/);
    // Only Deals confirmed to deliver to Scotland, still ranked by verified saving, not by delivered total.
    await expect(cards.getByRole("heading")).toHaveText([new RegExp(`^${brand} Coast Lamp`), new RegExp(`^${brand} Coast Speaker`)]);
    await expect(cards.nth(0)).toContainText("Save £40.00 (40%)");
    await expect(cards.nth(0)).toContainText("£25.00 delivery to Scotland");
    await expect(cards.nth(0)).toContainText("£85.00 delivered to Scotland");
    await expect(cards.nth(1)).toContainText("Northgate Electricals");
    await expect(cards.nth(1)).toContainText("Free delivery to Scotland");
    await expect(cards.nth(1)).toContainText("£80.00 delivered to Scotland");
    await expectNoAxeViolations(page);

    await cards.nth(1).getByRole("link", { name: new RegExp(`^${brand} Coast Speaker`) }).click();
    await expect(page).toHaveURL(/\/products\/[^?]+\?region=scotland$/);
    await expect(page.getByRole("form", { name: "Delivery nation" }).getByLabel("Your delivery nation")).toHaveValue(
      "scotland",
    );
    const rows = page.getByRole("table", { name: "Retailer offers" }).getByRole("row");
    await expect(rows.nth(1)).toContainText("£80.00 delivered to Scotland");
    await expect(rows.nth(2)).toContainText("Harbour Home");
    await expect(rows.nth(2)).toContainText("Doesn’t deliver to Scotland");

    await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Technology" }).click();
    await expect(page).toHaveURL(/\/categories\/technology\?region=scotland$/);
    await expect(page.getByRole("form", { name: "Filter and sort Deals" }).getByLabel("Delivers to")).toHaveValue(
      "scotland",
    );

    expect(await context.cookies()).toEqual([]);
  });
});

test.describe("Recording delivery in the editor console", () => {
  test("an Editor records delivery by nation, charges, restrictions and VAT basis, validated on the server and audited", async ({
    page,
  }) => {
    const editor = await signInAsNewEditor(page);
    const product = uniqueProduct();
    await createProduct(page, product);
    await page.getByRole("link", { name: "Add a Retailer Offer" }).click();
    await fillOfferForm(
      page,
      validOffer({
        price: "89.50",
        deliveryRegions: [],
        delivery: {
          England: { delivers: "Not known", charge: "3.99" },
          Scotland: { delivers: "Doesn’t deliver here" },
          Wales: { delivers: "Not known", charge: "free" },
        },
      }),
    );
    await page.getByRole("button", { name: "Save Retailer Offer" }).click();
    const summary = page.getByRole("heading", { name: "There is a problem" }).locator("..");
    await expect(summary).toContainText("Choose Delivers here for at least one nation");
    await expect(summary).toContainText("Remove the delivery charge to England, or choose Delivers here");
    await expect(page.getByLabel("Delivery charge to Wales (£)")).toHaveAccessibleDescription(
      /Enter the delivery charge to Wales in pounds and pence, like 3.99, or leave it empty/,
    );
    await expect(page.getByLabel("Delivery charge to England (£)")).toHaveValue("3.99");
    await expectNoAxeViolations(page);

    await fillDelivery(page, {
      deliveryRegions: [],
      delivery: {
        England: { delivers: "Delivers here", charge: "3.99" },
        Scotland: { delivers: "Doesn’t deliver here" },
        Wales: { delivers: "Delivers here", charge: "0" },
      },
      deliveryRestrictions: "Two-person delivery; no delivery to PO boxes",
    });
    await page.getByLabel("VAT basis of the price").selectOption({ label: "Includes VAT" });
    await page.getByRole("button", { name: "Save Retailer Offer" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Retailer Offer from Northgate Electricals");
    await page.getByRole("button", { name: "Publish offer" }).click();
    await expect(page.getByRole("region", { name: "Publication" })).toContainText("Published");
    const offerUrl = page.url();
    const publicUrl = (await page.getByRole("link", { name: "View public Product page" }).getAttribute("href"))!;

    await page.goto(publicUrl);
    const row = offerRow(page, "Northgate Electricals");
    await expect(row).toContainText("Includes VAT");
    await expect(row).toContainText(
      "Delivers to England and Wales · Doesn’t deliver to Scotland · Northern Ireland not confirmed",
    );
    await expect(row).toContainText("Free delivery to Wales");
    await expect(row).toContainText("£3.99 delivery to England");
    await expect(row.getByRole("group", { name: "Retailer’s delivery restrictions" })).toContainText(
      "Two-person delivery; no delivery to PO boxes",
    );
    await page.goto(`${publicUrl}?region=england`);
    await expect(row).toContainText("£93.49 delivered to England");

    await page.goto(offerUrl);
    const delivery = page.getByRole("group", { name: "Delivery by nation" });
    await expect(delivery.getByRole("group", { name: "Scotland", exact: true }).getByLabel("Doesn’t deliver here")).toBeChecked();
    await expect(page.getByLabel("Delivery charge to Wales (£)")).toHaveValue("0.00");
    await delivery.getByRole("group", { name: "Northern Ireland", exact: true }).getByLabel("Delivers here", { exact: true }).check();
    await page.getByLabel("Delivery charge to Northern Ireland (£)").fill("9.99");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("status")).toContainText("Changes saved");

    const rows = page.getByRole("table", { name: "Audit history" }).getByRole("row");
    await expect(rows.nth(1)).toContainText("Updated");
    await expect(rows.nth(1)).toContainText(editor.name);
    await expect(rows.nth(1)).toContainText("Delivers to: England, Wales → England, Wales, Northern Ireland");
    await expect(rows.nth(1)).toContainText(
      "Delivery charges: England £3.99; Wales free → England £3.99; Wales free; Northern Ireland £9.99",
    );
    const created = rows.last();
    await expect(created).toContainText("Created");
    await expect(created).toContainText("Doesn’t deliver to: None → Scotland");
    await expect(created).toContainText("Delivery restrictions: None → Two-person delivery; no delivery to PO boxes");
    await expect(created).toContainText("VAT basis: None → Includes VAT");
  });
});
