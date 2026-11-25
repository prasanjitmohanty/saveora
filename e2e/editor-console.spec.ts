import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { closeDb } from "@/db/client";
import {
  addOffer,
  createProduct,
  daysFromToday,
  fillOfferForm,
  fillProductForm,
  uniqueProduct,
  validOffer,
} from "./support/console";
import { signInAsNewEditor } from "./support/editor";

test.afterAll(async () => {
  await closeDb();
});

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
}

async function publicPageUrl(page: Page): Promise<string> {
  const href = await page.getByRole("link", { name: "View public Product page" }).getAttribute("href");
  expect(href).toMatch(/^\/products\//);
  return href!;
}

test.describe("Managing Retailer Offers in the editor console", () => {
  test("an editor creates a Product and Retailer Offer, then publishes and unpublishes it", async ({ page }) => {
    await signInAsNewEditor(page);
    const product = uniqueProduct();
    await page.getByRole("link", { name: "Create a Product" }).click();
    await fillProductForm(page, product);
    await page.getByRole("button", { name: "Create Product" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Fjell ${product.name}`);

    await addOffer(page, validOffer({ price: "89.50" }));
    const status = page.getByRole("region", { name: "Publication" });
    await expect(status).toContainText("Draft");
    const publicUrl = await publicPageUrl(page);
    const offerUrl = page.url();

    await page.goto(publicUrl);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Fjell ${product.name}`);
    await expect(page.getByText("No retailer offers are currently available for this product.")).toBeVisible();

    await page.goto(offerUrl);
    await page.getByRole("button", { name: "Publish offer" }).click();
    await expect(status).toContainText("Published");

    await page.goto(publicUrl);
    const row = page.getByRole("table", { name: "Retailer offers" }).getByRole("row").nth(1);
    await expect(row).toContainText("Northgate Electricals");
    await expect(row).toContainText("£89.50");
    await expect(row).toContainText("In stock");

    await page.goto(offerUrl);
    await page.getByRole("button", { name: "Unpublish offer" }).click();
    await expect(status).toContainText("Unpublished");

    await page.goto(publicUrl);
    await expect(page.getByRole("table", { name: "Retailer offers" })).toHaveCount(0);
    await expect(page.getByText("No retailer offers are currently available for this product.")).toBeVisible();
  });

  test("an editor updates a published offer and the public page shows the change", async ({ page }) => {
    await signInAsNewEditor(page);
    await createProduct(page, uniqueProduct());
    await addOffer(page, validOffer({ price: "89.50" }));
    await page.getByRole("button", { name: "Publish offer" }).click();
    await expect(page.getByRole("region", { name: "Publication" })).toContainText("Published");

    await page.getByLabel("Price (£)", { exact: true }).fill("79.00");
    await page.getByLabel("Stock status").selectOption({ label: "Low stock" });
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("status")).toContainText("Changes saved");

    await page.goto(await publicPageUrl(page));
    const row = page.getByRole("table", { name: "Retailer offers" }).getByRole("row").nth(1);
    await expect(row).toContainText("£79.00");
    await expect(row).toContainText("Low stock");
  });

  test("a manual offer needs a source, an expiry or recheck date, evidence for a comparison price and an approved URL", async ({
    page,
  }) => {
    await signInAsNewEditor(page);
    await createProduct(page, uniqueProduct());
    await page.getByRole("link", { name: "Add a Retailer Offer" }).click();
    await fillOfferForm(
      page,
      validOffer({
        retailerUrl: "https://northgate-electricals.example.evil.example/p/1",
        sourceDetails: "",
        recheckOn: "",
        comparisonPrice: "120.00",
        purchaseConditions: "Sale ends Sunday",
      }),
    );
    await page.getByRole("button", { name: "Save Retailer Offer" }).click();

    await expect(page.locator(":focus")).toContainText("There is a problem");
    await page.getByRole("link", { name: /must be on an approved Northgate Electricals domain/ }).click();
    await expect(page.getByLabel("Retailer product URL")).toBeFocused();
    await expect(page.getByLabel("Retailer product URL")).toHaveAccessibleDescription(
      /must be on an approved Northgate Electricals domain/,
    );
    await expect(page.getByLabel("Offer source")).toHaveAccessibleDescription(
      /Enter who or where this offer came from/,
    );
    await expect(page.getByLabel("Offer expires on")).toHaveAccessibleDescription(
      /Enter an expiry date or a recheck date/,
    );
    await expect(page.getByLabel("Comparison price source")).toHaveAccessibleDescription(
      /Enter the source of the comparison price/,
    );
    await expect(page.getByLabel("Comparison price observed at")).toHaveAccessibleDescription(
      /Enter when the comparison price was observed/,
    );
    await expect(page.getByLabel("Price (£)", { exact: true })).toHaveValue("89.50");
    await expectNoAxeViolations(page);

    await fillOfferForm(
      page,
      validOffer({
        comparisonPrice: "120.00",
        comparisonPriceSource: "Retailer price history page",
        comparisonPriceObservedAt: `${daysFromToday(-3)}T10:15`,
        purchaseConditions: "Sale ends Sunday",
        expiresOn: daysFromToday(5),
      }),
    );
    await page.getByRole("button", { name: "Save Retailer Offer" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Retailer Offer from Northgate Electricals");
  });

  test("a Product with an existing identifier is not duplicated, and title similarity does not merge", async ({
    page,
  }) => {
    await signInAsNewEditor(page);
    const product = uniqueProduct();
    const existingUrl = await createProduct(page, product);

    await page.goto("/editor/products/new");
    await fillProductForm(page, { ...product, name: `${product.name} (copy)` });
    await page.getByRole("button", { name: "Create Product" }).click();
    await expect(page.getByLabel("GTIN")).toHaveAccessibleDescription(/A Product with this GTIN already exists/);
    await page.getByRole("link", { name: `Go to Fjell ${product.name}` }).click();
    await expect(page).toHaveURL(existingUrl);

    await page.goto("/editor/products/new");
    await fillProductForm(page, {
      brand: "Lumio",
      name: "Aero Wireless Headphones",
      variantAttributes: "Colour: Black",
      category: "Technology",
    });
    await page.getByRole("button", { name: "Create Product" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Lumio Aero Wireless Headphones");
    expect(await publicPageUrl(page)).not.toBe("/products/lumio-aero-wireless-headphones-midnight-black");

    await page.goto("/editor/products/new");
    await fillProductForm(page, { ...uniqueProduct(), brand: "Lumio", gtin: "", mpn: "laero-blk" });
    await page.getByRole("button", { name: "Create Product" }).click();
    await expect(page.getByLabel("Manufacturer part number")).toHaveAccessibleDescription(
      /A Lumio Product with this manufacturer part number already exists/,
    );
  });

  test("an editor flags a Product match for review, which keeps the offer unpublished", async ({ page }) => {
    await signInAsNewEditor(page);
    await createProduct(page, uniqueProduct());
    await addOffer(page, validOffer());
    await page.getByRole("button", { name: "Publish offer" }).click();

    const match = page.getByRole("region", { name: "Product match" });
    await match.getByLabel("Why does this match need review?").fill("Retailer lists a different colour code");
    await match.getByRole("button", { name: "Flag match for review" }).click();
    await expect(match).toContainText("Needs review");
    await expect(match).toContainText("Retailer lists a different colour code");
    await expect(page.getByRole("region", { name: "Publication" })).toContainText("Unpublished");

    await page.getByRole("button", { name: "Publish offer" }).click();
    await expect(page.getByRole("region", { name: "Publication" })).toContainText(
      "Confirm the Product match before publishing",
    );

    await match.getByRole("button", { name: "Confirm match" }).click();
    await expect(match).toContainText("Confirmed");
    await page.getByRole("button", { name: "Publish offer" }).click();
    await expect(page.getByRole("region", { name: "Publication" })).toContainText("Published");
  });

  test("offer changes are recorded in the audit history", async ({ page }) => {
    const editor = await signInAsNewEditor(page);
    await createProduct(page, uniqueProduct());
    await addOffer(page, validOffer({ price: "89.50", deliveryRegions: ["England"] }));
    await page.getByRole("button", { name: "Publish offer" }).click();
    await expect(page.getByRole("region", { name: "Publication" })).toContainText("Published");
    await page.getByLabel("Price (£)", { exact: true }).fill("84.00");
    await page
      .getByRole("group", { name: "Delivery by nation" })
      .getByRole("group", { name: "Scotland", exact: true })
      .getByLabel("Delivers here", { exact: true })
      .check();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("status")).toContainText("Changes saved");

    const history = page.getByRole("table", { name: "Audit history" });
    const rows = history.getByRole("row");
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(1)).toContainText("Updated");
    await expect(rows.nth(1)).toContainText(editor.name);
    await expect(rows.nth(1)).toContainText("Price: £89.50 → £84.00");
    await expect(rows.nth(1)).toContainText("Delivers to: England → England, Scotland");
    await expect(rows.nth(2)).toContainText("Published");
    await expect(rows.nth(2)).toContainText("Publication state: Draft → Published");
    await expect(rows.nth(3)).toContainText("Created");
    await expect(rows.nth(3)).toContainText("Offer source");
  });

  test("console actions authorise on the server, even from a form loaded before signing out", async ({
    page,
    context,
  }) => {
    await signInAsNewEditor(page);
    await createProduct(page, uniqueProduct());
    await addOffer(page, validOffer());
    const publicUrl = await publicPageUrl(page);

    const otherTab = await context.newPage();
    await otherTab.goto("/editor");
    await otherTab.getByRole("button", { name: "Sign out" }).click();
    await expect(otherTab).toHaveURL(/\/editor\/sign-in$/);

    await page.getByRole("button", { name: "Publish offer" }).click();
    await expect(page).toHaveURL(/\/editor\/sign-in$/);
    await page.goto(publicUrl);
    await expect(page.getByRole("table", { name: "Retailer offers" })).toHaveCount(0);
  });

  test("console pages have no detectable WCAG 2.2 AA violations", async ({ page }) => {
    await signInAsNewEditor(page);
    await expectNoAxeViolations(page);

    await page.goto("/editor/products/new");
    await expectNoAxeViolations(page);
    await page.getByRole("button", { name: "Create Product" }).click();
    await expect(page.locator(":focus")).toContainText("There is a problem");
    await expectNoAxeViolations(page);

    await createProduct(page, uniqueProduct());
    await expectNoAxeViolations(page);
    await page.getByRole("link", { name: "Add a Retailer Offer" }).click();
    await expectNoAxeViolations(page);
    await fillOfferForm(page, validOffer());
    await page.getByRole("button", { name: "Save Retailer Offer" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Retailer Offer from");
    await page.getByRole("button", { name: "Publish offer" }).click();
    await expect(page.getByRole("region", { name: "Publication" })).toContainText("Published");
    await expectNoAxeViolations(page);
  });
});

test.describe("Editor console without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("an editor signs in, creates a Product and publishes a Retailer Offer", async ({ page }) => {
    await signInAsNewEditor(page);
    const product = uniqueProduct();
    await createProduct(page, product);

    await page.getByRole("link", { name: "Add a Retailer Offer" }).click();
    await fillOfferForm(page, validOffer({ sourceDetails: "" }));
    await page.getByRole("button", { name: "Save Retailer Offer" }).click();
    await expect(page.getByLabel("Offer source")).toHaveAccessibleDescription(
      /Enter who or where this offer came from/,
    );

    await page.getByLabel("Offer source").fill("Retailer product page, checked by the editor");
    await page.getByRole("button", { name: "Save Retailer Offer" }).click();
    await page.getByRole("button", { name: "Publish offer" }).click();
    await expect(page.getByRole("region", { name: "Publication" })).toContainText("Published");

    await page.goto(await publicPageUrl(page));
    await expect(page.getByRole("table", { name: "Retailer offers" })).toContainText("Northgate Electricals");
  });
});
