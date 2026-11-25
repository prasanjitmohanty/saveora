import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { closeDb } from "@/db/client";
import { getProductPage, suppressOfferFromSourceEvidence } from "@/modules/catalog";
import { runFeedSource } from "@/modules/ingestion";
import { signInAsNewEditor } from "./support/editor";
import { feedRecord, harbourHomeRecord, importPriceHistory, writeFeed } from "./support/feeds";
import { openListedProduct, searchFor } from "./support/search";

const DAY_MS = 24 * 60 * 60 * 1000;

test.afterAll(async () => {
  await closeDb();
});

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
}

function uniqueBrand(prefix: string): string {
  return `${prefix}${randomUUID().replaceAll("-", "").slice(0, 7)}`;
}

function offerRow(page: Page, retailer: string) {
  return page.getByRole("table", { name: "Retailer offers" }).getByRole("row").filter({ hasText: retailer });
}

function offerIdFromHref(href: string): string {
  const match = /^\/go\/([0-9a-f-]{36})$/.exec(href);
  if (!match) throw new Error(`Not a click-through href: ${href}`);
  return match[1]!;
}

test.describe("Offer freshness and expiry lifecycle", () => {
  test("a stale offer leaves active Deals, is marked unverified with no savings claim, and returns once revalidated", async ({
    page,
  }) => {
    const brand = uniqueBrand("fr");
    const jacket = feedRecord({ brand, title: "Freshness Jacket", category: "Audio" });

    // Seed a 15-day established £100 history followed by a £75 drop 2 days ago (now >24 h stale).
    const now = Date.now();
    const start = now - 18 * DAY_MS;
    for (let day = 0; day <= 15; day++) {
      await writeFeed("e2e-freshness-stale", [{ ...jacket, price: "100.00" }]);
      expect(await runFeedSource("e2e-freshness-stale", { now: new Date(start + day * DAY_MS) })).toMatchObject({
        status: "succeeded",
      });
    }
    await writeFeed("e2e-freshness-stale", [{ ...jacket, price: "75.00" }]);
    expect(await runFeedSource("e2e-freshness-stale", { now: new Date(now - 2 * DAY_MS) })).toMatchObject({
      status: "succeeded",
    });

    // Not in active Deal discovery while stale.
    await searchFor(page, brand);
    await expect(page.getByRole("list", { name: "Deals" })).toHaveCount(0);

    // Product page explicitly marks the offer Unverified and makes no savings claim.
    await openListedProduct(page, jacket);
    await expect(page.getByRole("note", { name: "Unverified offers notice" })).toContainText("Unverified prices");
    const row = offerRow(page, "Northgate Electricals");
    await expect(row).toContainText("Unverified – not checked in the last 24 hours");
    await expect(row).not.toContainText("Save £");
    await expectNoAxeViolations(page);

    // Revalidating via a fresh feed import restores the Deal in discovery and on the Product page.
    await writeFeed("e2e-freshness-stale", [{ ...jacket, price: "75.00" }]);
    expect(await runFeedSource("e2e-freshness-stale", { now: new Date() })).toMatchObject({ status: "succeeded" });

    await searchFor(page, brand);
    await expect(page.getByRole("list", { name: "Deals" })).toContainText("Freshness Jacket");
    await page.getByRole("list", { name: "Deals" }).getByRole("link", { name: /Freshness Jacket/ }).click();
    await expect(offerRow(page, "Northgate Electricals")).toContainText("Save £25.00 (25%)");
    await expect(page.getByRole("note", { name: "Unverified offers notice" })).toHaveCount(0);
  });

  test("expired offers leave discovery immediately, show an expired state with live alternatives (noindex), and return 404 after the grace window", async ({
    page,
  }) => {
    const brand = uniqueBrand("ex");
    const expiring = feedRecord({ brand, title: "Expiring Speaker", category: "Audio" });
    const liveAlt = feedRecord({ brand, title: "Live Alternative Speaker", category: "Audio" });
    await importPriceHistory("e2e-freshness-expired", [
      { record: expiring, wasPrice: "120.00", price: "85.00" },
      { record: liveAlt, wasPrice: "50.00", price: "12.00" },
    ]);

    await openListedProduct(page, expiring);
    const expiredUrl = new URL(page.url()).pathname;
    const slug = expiredUrl.replace("/products/", "");

    // Expire the offer via authoritative feed expiry date (2 days ago).
    const twoDaysAgo = new Date(Date.now() - 2 * DAY_MS).toISOString();
    await writeFeed("e2e-freshness-expired", [
      { ...expiring, price: "85.00", expires_at: twoDaysAgo },
      { ...liveAlt, price: "12.00" },
    ]);
    expect(await runFeedSource("e2e-freshness-expired")).toMatchObject({ status: "succeeded" });

    // Removed from active discovery immediately.
    await searchFor(page, `${brand} Expiring Speaker`);
    await expect(page.getByRole("list", { name: "Deals" })).toHaveCount(0);

    // Product page shows clear expired state, noindex, no savings claim, and live alternatives.
    const response = await page.goto(expiredUrl);
    expect(response?.status()).toBe(200);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(page.getByRole("note", { name: "Expired offer notice" })).toContainText("Expired offers");
    await expect(page.getByRole("region", { name: "Live alternatives" })).toContainText("Live Alternative Speaker");
    await expectNoAxeViolations(page);

    // Once past the 30-day grace window, the Product page transitions to `gone` (returns 404, never redirects).
    const pastGrace = await getProductPage(slug, { now: new Date(Date.now() + 45 * DAY_MS) });
    expect(pastGrace?.lifecycle).toBe("gone");

    // A Product whose offer expired 40 days ago returns HTTP 404 directly rather than redirecting.
    const ancient = feedRecord({ brand, title: "Ancient Speaker", category: "Audio" });
    await writeFeed("e2e-freshness-expired", [
      { ...expiring, price: "85.00", expires_at: twoDaysAgo },
      { ...liveAlt, price: "90.00" },
      { ...ancient, price: "70.00", expires_at: new Date(Date.now() - 40 * DAY_MS).toISOString() },
    ]);
    await runFeedSource("e2e-freshness-expired");
    // Fetch ancient slug by searching / checking via direct slug convention
    const ancientSlug = `${brand.toLowerCase()}-ancient-speaker-slate-m`;
    const gone = await page.request.get(`/products/${ancientSlug}`, { maxRedirects: 0 });
    expect(gone.status()).toBe(404);
    expect(gone.headers().location).toBeUndefined();
  });
});

test.describe("Shopper reports, suppression, and editorial resolution", () => {
  test("a single report pauses savings claims without suppressing the offer; a second report suppresses it; authoritative source evidence suppresses immediately", async ({
    page,
    context,
  }) => {
    const brand = uniqueBrand("rp");
    const reported = feedRecord({ brand, title: "Reported Headphones", category: "Audio" });
    const sourceBad = harbourHomeRecord(feedRecord({ brand, title: "Source Suppressed Speaker", category: "Audio" }));
    await importPriceHistory("e2e-reports", [
      { record: reported, wasPrice: "100.00", price: "75.00" },
      { record: sourceBad, wasPrice: "100.00", price: "70.00" },
    ]);

    await openListedProduct(page, reported);
    const productPath = new URL(page.url()).pathname;
    const row = offerRow(page, "Northgate Electricals");
    await expect(row).toContainText("Save £25.00 (25%)");
    const offerHref = (await row.getByRole("link", { name: "View at Northgate Electricals" }).getAttribute("href"))!;
    const offerId = offerIdFromHref(offerHref);

    // Visitor submits a high-risk Wrong price report without an account or cookies.
    await context.clearCookies();
    await row.getByRole("link", { name: "Report an issue with Northgate Electricals’s offer" }).click();
    await expect(page).toHaveURL(new RegExp(`/report\\?offer=${offerId}$`));
    await expectNoAxeViolations(page);
    await page.getByRole("radio", { name: "Wrong price" }).check();
    await page.getByLabel("Extra details (optional)").fill("Retailer page shows £95.00 now.");
    await page.getByRole("button", { name: "Send report" }).click();

    await expect(page.getByRole("status")).toContainText("Report received");
    await expect(page.getByRole("status")).toContainText("within one UK business day");
    expect(await context.cookies()).toEqual([]);

    // Offer stays visible on Product page, but savings claim is paused and it leaves active Deals.
    await page.goto(productPath);
    const updatedRow = offerRow(page, "Northgate Electricals");
    await expect(updatedRow).toContainText("£75.00");
    await expect(updatedRow).toContainText("Under review – savings claim paused");
    await expect(updatedRow).not.toContainText("Save £25.00");
    await searchFor(page, `${brand} Reported Headphones`);
    await expect(page.getByRole("list", { name: "Deals" })).toHaveCount(0);

    // Second corroborating report suppresses the offer from public pages and /go redirect.
    await page.goto(`/report?offer=${offerId}`);
    await page.getByRole("radio", { name: "Dead link" }).check();
    await page.getByRole("button", { name: "Send report" }).click();
    await expect(page.getByRole("status")).toContainText("hidden while our editors review it");

    await page.goto(productPath);
    await expect(page.getByText("No retailer offers are currently available for this product.")).toBeVisible();
    const goResponse = await page.request.get(`/go/${offerId}`, { maxRedirects: 0 });
    expect(goResponse.status()).toBe(410);

    // Authoritative source evidence immediately suppresses an invalid offer without needing corroboration.
    await openListedProduct(page, sourceBad);
    const badPath = new URL(page.url()).pathname;
    const badOfferId = offerIdFromHref(
      (await offerRow(page, "Harbour Home").getByRole("link", { name: "View at Harbour Home" }).getAttribute("href"))!,
    );
    expect(
      await suppressOfferFromSourceEvidence(
        badOfferId,
        "Retailer confirmed pricing feed error",
        { id: "source-check", name: "Feed monitor" },
      ),
    ).toEqual({ ok: true });
    await page.goto(badPath);
    await expect(page.getByText("No retailer offers are currently available for this product.")).toBeVisible();
    expect((await page.request.get(`/go/${badOfferId}`, { maxRedirects: 0 })).status()).toBe(410);
  });

  test("an editor resolves reports in the queue and sees the outcome reflected on the public Product page, and visitors have a contact route", async ({
    page,
  }) => {
    const brand = uniqueBrand("rs");
    const toRevalidate = feedRecord({ brand, title: "Revalidated Torch", category: "Audio" });
    const toUnpublish = harbourHomeRecord(feedRecord({ brand, title: "Unpublished Lantern", category: "Audio" }));
    await importPriceHistory("e2e-reports-resolve", [
      { record: toRevalidate, wasPrice: "100.00", price: "75.00" },
      { record: toUnpublish, wasPrice: "100.00", price: "70.00" },
    ]);

    await openListedProduct(page, toRevalidate);
    const revalidatePath = new URL(page.url()).pathname;
    const revalidateOfferId = offerIdFromHref(
      (await offerRow(page, "Northgate Electricals").getByRole("link", { name: "View at Northgate Electricals" }).getAttribute("href"))!,
    );

    await openListedProduct(page, toUnpublish);
    const unpublishPath = new URL(page.url()).pathname;
    const unpublishOfferId = offerIdFromHref(
      (await offerRow(page, "Harbour Home").getByRole("link", { name: "View at Harbour Home" }).getAttribute("href"))!,
    );

    // Submit reports for both offers (corroborating the first so it is suppressed before editor revalidation).
    for (const [id, reason] of [
      [revalidateOfferId, "Wrong price"],
      [revalidateOfferId, "Expired offer"],
      [unpublishOfferId, "Misleading terms"],
    ] as const) {
      await page.goto(`/report?offer=${id}`);
      await page.getByRole("radio", { name: reason }).check();
      await page.getByRole("button", { name: "Send report" }).click();
      await expect(page.getByRole("status")).toContainText("Report received");
    }

    // Contact route is linked from the footer and accessible.
    await page.goto("/");
    await page.getByRole("contentinfo").getByRole("link", { name: "Contact and issue escalation" }).click();
    await expect(page).toHaveURL(/\/contact$/);
    await expect(page).toHaveTitle("Contact and issue escalation | Saveora");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Contact and issue escalation");
    await expect(page.getByRole("main")).toContainText("one UK business day");
    await expectNoAxeViolations(page);

    // Editor signs in, reviews the queue, revalidates the first offer, and unpublishes the second.
    await signInAsNewEditor(page);
    await page.getByRole("navigation", { name: "Editor console" }).getByRole("link", { name: "Shopper reports" }).click();
    await expect(page).toHaveURL(/\/editor\/reports$/);
    await expect(page).toHaveTitle("Shopper reports | Saveora editor console");
    await expectNoAxeViolations(page);

    const revalidateCard = page.getByRole("article").filter({ hasText: "Revalidated Torch" }).first();
    await expect(revalidateCard).toContainText("High risk");
    await expect(revalidateCard).toContainText("Offer suppressed");
    await revalidateCard.getByLabel("Resolution note (optional)").fill("Verified live at £75.00 on retailer site.");
    await revalidateCard.getByRole("button", { name: "Revalidate and keep live" }).click();

    const unpublishCard = page.getByRole("article").filter({ hasText: "Unpublished Lantern" }).first();
    await unpublishCard.getByLabel("Resolution note (optional)").fill("Confirmed promotion ended.");
    await unpublishCard.getByRole("button", { name: "Unpublish offer" }).click();

    // Public pages immediately reflect both editor decisions.
    await page.goto(revalidatePath);
    await expect(offerRow(page, "Northgate Electricals")).toContainText("Save £25.00 (25%)");
    await expect(offerRow(page, "Northgate Electricals")).not.toContainText("Under review");

    await page.goto(unpublishPath);
    await expect(page.getByText("No retailer offers are currently available for this product.")).toBeVisible();
  });
});
