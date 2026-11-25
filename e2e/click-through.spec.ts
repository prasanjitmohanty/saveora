import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { closeDb } from "@/db/client";
import { saveProduct, saveRetailer, saveRetailerOffer, unpublishOffer } from "@/modules/catalog";
import { followOfferLink, listDailyClickCounts, listOutboundClicks, rollupExpiredClicks } from "@/modules/clicks";
import { runFeedSource } from "@/modules/ingestion";
import { feedRecord, harbourHomeRecord, importPriceHistory, writeFeed, type FeedRecord } from "./support/feeds";
import { openListedProduct, searchFor } from "./support/search";

// Retailer actions on public pages go through the first-party redirect /go/<offer id>.
// Tests inspect the redirect itself (maxRedirects: 0) or watch the browser's
// request for the destination, whose host this browser never resolves: nothing
// ever reaches a real network or retailer.
test.use({ launchOptions: { args: ["--host-resolver-rules=MAP *.example ~NOTFOUND"] } });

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

async function openProductPage(page: Page, record: FeedRecord) {
  await openListedProduct(page, record);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(record.title);
}

function offerRow(page: Page, retailer: string) {
  return page.getByRole("table", { name: "Retailer offers" }).getByRole("row").filter({ hasText: retailer });
}

/** The opaque offer id in a /go/<offer id> href. */
function offerIdOf(href: string): string {
  const match = /^\/go\/([0-9a-f-]{36})$/.exec(href);
  if (!match) throw new Error(`Not a click-through href: ${href}`);
  return match[1]!;
}

test.describe("Following an Affiliate Link", () => {
  test("forwards in one click to the approved tracking link and records an anonymous Affiliate Click", async ({
    page,
  }) => {
    const jacket = feedRecord();
    await importRecords("e2e-clicks-affiliate", [jacket]);

    await openProductPage(page, jacket);
    const row = offerRow(page, "Northgate Electricals");
    await expect(row).toContainText("Affiliate link – we may earn commission");
    const link = row.getByRole("link", { name: "View at Northgate Electricals" });
    await expect(link).toHaveAttribute("rel", "sponsored nofollow");
    const href = (await link.getAttribute("href"))!;
    const offerId = offerIdOf(href);

    const response = await page.request.get(href, { maxRedirects: 0 });
    expect(response.status()).toBe(302);
    const headers = response.headers();
    expect(headers["cache-control"]).toContain("no-store");
    expect(headers["x-robots-tag"]).toContain("noindex");
    expect(headers["set-cookie"]).toBeUndefined();
    const location = new URL(headers.location!);
    const tracking = new URL(jacket.tracking_link!);
    expect(location.origin + location.pathname).toBe(tracking.origin + tracking.pathname);
    expect(location.searchParams.get("id")).toBe(tracking.searchParams.get("id"));
    const clickReference = location.searchParams.get("clickref");
    expect(clickReference).toMatch(/^[0-9a-f]{32}$/);

    const clicks = await listOutboundClicks({ offerId });
    expect(clicks).toHaveLength(1);
    const [click] = clicks;
    expect(Object.keys(click!).sort()).toEqual(
      ["clickReference", "clickedAt", "feedSourceKey", "linkKind", "offerId", "retailerId"].sort(),
    );
    expect(click).toMatchObject({
      offerId,
      linkKind: "affiliate",
      feedSourceKey: "e2e-clicks-affiliate",
      clickReference,
    });
    expect(click!.retailerId).toMatch(/^[0-9a-f-]{36}$/);
    expect(Math.abs(click!.clickedAt.getTime() - Date.now())).toBeLessThan(60_000);
  });

  test("takes the shopper straight to the network in one click, without an interstitial or cookies", async ({
    page,
    context,
  }) => {
    const jacket = feedRecord();
    await importRecords("e2e-clicks-browser", [jacket]);
    await openProductPage(page, jacket);
    await context.clearCookies();
    const destination = page.waitForRequest(
      (request) => new URL(request.url()).hostname === "track.fixture-network.example",
    );
    await offerRow(page, "Northgate Electricals").getByRole("link", { name: "View at Northgate Electricals" }).click();

    const request = await destination;
    expect(request.url()).toMatch(/^https:\/\/track\.fixture-network\.example\/c\?id=NG-[0-9a-f]+&clickref=[0-9a-f]{32}$/);
    // The only hop between the click and the network is the first-party redirect.
    const hop = request.redirectedFrom();
    expect(new URL(hop!.url()).pathname).toMatch(/^\/go\//);
    expect(hop!.redirectedFrom()).toBeNull();
    expect((await hop!.response())?.status()).toBe(302);
    expect(await context.cookies()).toEqual([]);
  });
});

test.describe("Following a Direct Retailer Link", () => {
  test("is labelled as earning no commission and forwards to the retailer's own page", async ({ page }) => {
    const jacket = feedRecord({ tracking_link: null });
    await importRecords("e2e-clicks-direct", [jacket]);

    await openProductPage(page, jacket);
    const row = offerRow(page, "Northgate Electricals");
    await expect(row).toContainText("Direct retailer link – we don’t earn commission");
    await expect(row).not.toContainText("Affiliate link");
    const link = row.getByRole("link", { name: "View at Northgate Electricals" });
    await expect(link).toHaveAttribute("rel", "nofollow");
    const href = (await link.getAttribute("href"))!;

    const response = await page.request.get(href, { maxRedirects: 0 });
    expect(response.status()).toBe(302);
    expect(response.headers().location).toBe(jacket.link);
    expect(response.headers()["set-cookie"]).toBeUndefined();

    const clicks = await listOutboundClicks({ offerId: offerIdOf(href) });
    expect(clicks).toEqual([
      expect.objectContaining({ linkKind: "direct", feedSourceKey: null, clickReference: null }),
    ]);
  });
});

test.describe("Requests that aren't a shopper's click", () => {
  test("HEAD requests and browser prefetches are forwarded but never counted", async ({ page }) => {
    const jacket = feedRecord();
    await importRecords("e2e-clicks-prefetch", [jacket]);
    await openProductPage(page, jacket);
    const href = (await offerRow(page, "Northgate Electricals").getByRole("link", { name: /^View at / }).getAttribute("href"))!;

    const head = await page.request.head(href, { maxRedirects: 0 });
    expect(head.status()).toBe(302);
    const prefetches: Record<string, string>[] = [
      { "Sec-Purpose": "prefetch" },
      { "Sec-Purpose": "prefetch;prerender" },
      { Purpose: "prefetch" },
    ];
    for (const headers of prefetches) {
      const prefetch = await page.request.get(href, { maxRedirects: 0, headers });
      expect(prefetch.status()).toBe(302);
      expect(new URL(prefetch.headers().location!).hostname).toBe("track.fixture-network.example");
    }
    expect(await listOutboundClicks({ offerId: offerIdOf(href) })).toEqual([]);

    await page.request.get(href, { maxRedirects: 0 });
    expect(await listOutboundClicks({ offerId: offerIdOf(href) })).toHaveLength(1);
  });
});

test.describe("Links that fail validation", () => {
  test("an Affiliate Link off the network's approved tracking domains is replaced by the Direct Retailer Link", async ({
    page,
  }) => {
    const jacket = feedRecord({ tracking_link: "https://track.lookalike-network.example/c?id=1" });
    await importRecords("e2e-clicks-invalid", [jacket]);

    await openProductPage(page, jacket);
    const row = offerRow(page, "Northgate Electricals");
    await expect(row).toContainText("Direct retailer link – we don’t earn commission");
    const href = (await row.getByRole("link", { name: "View at Northgate Electricals" }).getAttribute("href"))!;
    const response = await page.request.get(href, { maxRedirects: 0 });
    expect(response.headers().location).toBe(jacket.link);
  });

  test("a link that is no longer on the retailer's approved domains is turned off and never redirects", async ({
    page,
  }) => {
    const retailer = { slug: "e2e-click-outfitters", name: "Click Outfitters" };
    await saveRetailer({ ...retailer, approvedDomains: ["click-outfitters.example"] });
    const jacket = feedRecord({
      advertiser_id: "2010",
      link: `https://click-outfitters.example/p/${randomUUID().slice(0, 8)}`,
    });
    await importRecords("e2e-clicks-retailer", [jacket]);
    await openProductPage(page, jacket);
    const href = (await offerRow(page, "Click Outfitters").getByRole("link", { name: /^View at / }).getAttribute("href"))!;

    // The retailer moves to a new domain: the offer's stored links are no longer approved.
    await saveRetailer({ ...retailer, approvedDomains: ["click-outfitters-new.example"] });
    await page.reload();
    const row = offerRow(page, "Click Outfitters");
    await expect(row.getByRole("link", { name: /^View at / })).toHaveCount(0);
    await expect(row).toContainText("Retailer link unavailable");
    await expect(row).toContainText("We couldn’t confirm this link goes to Click Outfitters’s website");

    const response = await page.goto(href);
    expect(response?.status()).toBe(404);
    expect(response?.headers()["x-robots-tag"]).toContain("noindex");
    await expect(page).toHaveTitle("Retailer link unavailable | Saveora");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Retailer link unavailable");
    await expectNoAxeViolations(page);
    await page.getByRole("link", { name: "Back to this product’s offers" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText(jacket.title);
    expect(await listOutboundClicks({ offerId: offerIdOf(href) })).toEqual([]);
  });

  test("an offer without a retailer link shows the action as unavailable", async ({ page }) => {
    const suffix = randomUUID().slice(0, 8);
    const slug = `fjell-linkless-gloves-${suffix}`;
    await saveProduct({ slug, brand: "Fjell", name: `Linkless Gloves ${suffix}` });
    await saveRetailerOffer({
      productSlug: slug,
      retailerSlug: "harbour-home",
      source: "e2e",
      externalId: `linkless-${suffix}`,
      price: { amountMinor: 1999, currency: "GBP" },
      stockStatus: "in_stock",
      lastCheckedAt: new Date(),
      publicationState: "published",
    });

    await page.goto(`/products/${slug}`);
    const row = offerRow(page, "Harbour Home");
    await expect(row.getByRole("link", { name: /^View at / })).toHaveCount(0);
    await expect(row).toContainText("Retailer link unavailable");
    await expect(row).toContainText("Harbour Home hasn’t given us a link for this offer.");
    await expectNoAxeViolations(page);
  });

  test("unpublished and expired offers, and unknown links, never redirect", async ({ page }) => {
    const DAY_MS = 86_400_000;
    const withdrawn = feedRecord();
    const expiring = harbourHomeRecord(withdrawn, { expires_at: new Date(Date.now() + DAY_MS).toISOString() });
    await importRecords("e2e-clicks-expired", [withdrawn, expiring]);
    await openProductPage(page, withdrawn);
    const withdrawnId = offerIdOf((await offerRow(page, "Northgate Electricals").getByRole("link", { name: /^View at / }).getAttribute("href"))!);
    const expiringId = offerIdOf((await offerRow(page, "Harbour Home").getByRole("link", { name: /^View at / }).getAttribute("href"))!);

    await unpublishOffer(withdrawnId, { id: "e2e-editor", name: "E2E Editor" });
    const unpublished = await page.goto(`/go/${withdrawnId}`);
    expect(unpublished?.status()).toBe(410);
    expect(unpublished?.headers()["x-robots-tag"]).toContain("noindex");
    await expect(page).toHaveTitle("This offer is no longer available | Saveora");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This offer is no longer available");
    await expectNoAxeViolations(page);
    await page.getByRole("link", { name: "See current offers for this product" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText(withdrawn.title);
    expect(await listOutboundClicks({ offerId: withdrawnId })).toEqual([]);

    // Once its expiry date has passed, the Harbour Home offer is no longer followed either.
    expect(await followOfferLink(expiringId, { record: true, now: new Date(Date.now() + 3 * DAY_MS) })).toMatchObject({
      outcome: "withdrawn",
    });
    expect(await listOutboundClicks({ offerId: expiringId })).toEqual([]);

    for (const unknown of [randomUUID(), "not-an-offer"]) {
      const response = await page.request.get(`/go/${unknown}`, { maxRedirects: 0 });
      expect(response.status()).toBe(404);
      expect(response.headers().location).toBeUndefined();
      expect(await response.text()).toContain("Retailer link not found");
    }
  });
});

test.describe("Affiliate Disclosure", () => {
  test("is shown next to a Product's offers and links to the full disclosure, also linked from every page", async ({
    page,
  }) => {
    await page.goto("/products/lumio-pulse-wireless-earbuds-white");
    const offers = page.getByRole("region", { name: "Retailer offers" });
    const disclosure = offers.getByRole("note", { name: "Affiliate Disclosure" });
    await expect(disclosure).toContainText("we may earn commission");
    await expect(disclosure).toContainText("Direct retailer links earn us nothing");
    // The notice comes before the first retailer action in reading order.
    const text = await offers.innerText();
    expect(text.indexOf("we may earn commission")).toBeGreaterThan(-1);
    expect(text.indexOf("we may earn commission")).toBeLessThan(text.indexOf("View at"));

    await disclosure.getByRole("link", { name: "How we make money" }).click();
    await expect(page).toHaveURL(/\/affiliate-disclosure$/);
    await expect(page).toHaveTitle("Affiliate disclosure | Saveora");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Affiliate disclosure");
    await expect(page.getByRole("main")).toContainText("Commission never changes the price you pay");
    await expect(page.getByRole("main")).toContainText("We don’t record your IP address");
    await expectNoAxeViolations(page);

    await page.goto("/");
    await page.getByRole("contentinfo").getByRole("link", { name: "Affiliate disclosure" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Affiliate disclosure");
  });

  test("Deal listings carry the disclosure and send each retailer action through the click-through", async ({
    page,
  }) => {
    const brand = `cl${randomUUID().replaceAll("-", "").slice(0, 7)}`;
    const affiliate = feedRecord({ brand, title: "Listing Lantern", category: "Audio" });
    const direct = harbourHomeRecord(feedRecord({ brand, title: "Listing Torch", category: "Audio" }), {
      tracking_link: null,
    });
    await importPriceHistory("e2e-clicks-listing", [
      { record: affiliate, wasPrice: "100.00", price: "80.00" },
      { record: direct, wasPrice: "100.00", price: "70.00" },
    ]);

    await searchFor(page, brand);
    const deals = page.getByRole("list", { name: "Deals" });
    await expect(deals.getByRole("article")).toHaveCount(2);
    const disclosure = page.getByRole("note", { name: "Affiliate Disclosure" });
    await expect(disclosure).toContainText("we may earn commission");

    const lantern = deals.getByRole("article").filter({ hasText: "Listing Lantern" });
    await expect(lantern).toContainText("Affiliate link – we may earn commission");
    const lanternLink = lantern.getByRole("link", { name: "View at Northgate Electricals" });
    await expect(lanternLink).toHaveAttribute("rel", "sponsored nofollow");
    expect(offerIdOf((await lanternLink.getAttribute("href"))!)).toBeTruthy();

    const torch = deals.getByRole("article").filter({ hasText: "Listing Torch" });
    await expect(torch).toContainText("Direct retailer link – we don’t earn commission");
    const torchLink = torch.getByRole("link", { name: "View at Harbour Home" });
    await expect(torchLink).toHaveAttribute("rel", "nofollow");
    const response = await page.request.get((await torchLink.getAttribute("href"))!, { maxRedirects: 0 });
    expect(response.headers().location).toBe(direct.link);
    await expectNoAxeViolations(page);
  });
});

test.describe("Click retention", () => {
  test("keeps raw clicks for 90 days, then rolls whole London days into daily counts and deletes the raw rows", async ({
    page,
  }) => {
    const affiliate = feedRecord();
    const direct = harbourHomeRecord(affiliate, { tracking_link: null });
    await importRecords("e2e-clicks-retention", [affiliate, direct]);

    await openProductPage(page, affiliate);
    const affiliateId = offerIdOf((await offerRow(page, "Northgate Electricals").getByRole("link", { name: /^View at / }).getAttribute("href"))!);
    const directId = offerIdOf((await offerRow(page, "Harbour Home").getByRole("link", { name: /^View at / }).getAttribute("href"))!);

    // Reference date in GMT: 90 calendar days earlier is 2026-08-27 (BST, UTC+1),
    // whose London midnight is 2026-08-26T23:00:00Z.
    const now = new Date("2026-11-25T15:30:00Z");

    // Affiliate clicks: 2 on 2026-08-25, 1 at 2026-08-26 23:59 BST (older than 90 days),
    // 1 at 2026-08-27 00:00 BST (on the 90th day, retained), and 1 recent click.
    for (const clickedAt of [
      "2026-08-25T09:00:00Z",
      "2026-08-25T21:15:00Z",
      "2026-08-26T22:59:00Z",
      "2026-08-26T23:00:00Z",
      "2026-11-24T12:00:00Z",
    ]) {
      expect(await followOfferLink(affiliateId, { record: true, now: new Date(clickedAt) })).toMatchObject({
        outcome: "redirect",
        linkKind: "affiliate",
        recorded: true,
      });
    }

    // Direct clicks: 2 on 2026-08-25 (null feedSourceKey) and 1 recent click.
    for (const clickedAt of ["2026-08-25T10:00:00Z", "2026-08-25T14:00:00Z", "2026-11-24T12:00:00Z"]) {
      expect(await followOfferLink(directId, { record: true, now: new Date(clickedAt) })).toMatchObject({
        outcome: "redirect",
        linkKind: "direct",
        recorded: true,
      });
    }

    const firstRun = await rollupExpiredClicks({ now });
    expect(firstRun.cutoffDay).toBe("2026-08-27");
    expect(firstRun.rolledUpClicks).toBeGreaterThanOrEqual(5);

    const remainingAffiliate = await listOutboundClicks({ offerId: affiliateId });
    expect(remainingAffiliate.map((click) => click.clickedAt.toISOString())).toEqual([
      "2026-08-26T23:00:00.000Z",
      "2026-11-24T12:00:00.000Z",
    ]);

    const affiliateDaily = await listDailyClickCounts({ offerId: affiliateId });
    expect(affiliateDaily).toHaveLength(2);
    expect(Object.keys(affiliateDaily[0]!).sort()).toEqual(
      ["clicks", "day", "feedSourceKey", "linkKind", "offerId", "retailerId"].sort(),
    );
    expect(affiliateDaily).toEqual([
      expect.objectContaining({
        day: "2026-08-25",
        offerId: affiliateId,
        feedSourceKey: "e2e-clicks-retention",
        linkKind: "affiliate",
        clicks: 2,
      }),
      expect.objectContaining({
        day: "2026-08-26",
        offerId: affiliateId,
        feedSourceKey: "e2e-clicks-retention",
        linkKind: "affiliate",
        clicks: 1,
      }),
    ]);

    const remainingDirect = await listOutboundClicks({ offerId: directId });
    expect(remainingDirect.map((click) => click.clickedAt.toISOString())).toEqual(["2026-11-24T12:00:00.000Z"]);
    expect(await listDailyClickCounts({ offerId: directId })).toEqual([
      expect.objectContaining({
        day: "2026-08-25",
        offerId: directId,
        feedSourceKey: null,
        linkKind: "direct",
        clicks: 2,
      }),
    ]);

    // Re-running at the same instant is idempotent and changes no totals.
    expect(await rollupExpiredClicks({ now })).toMatchObject({ rolledUpClicks: 0, updatedBuckets: 0 });

    // Additional clicks on an already-rolled-up day merge into the existing buckets (including null feedSourceKey).
    await followOfferLink(affiliateId, { record: true, now: new Date("2026-08-25T18:00:00Z") });
    await followOfferLink(directId, { record: true, now: new Date("2026-08-25T18:00:00Z") });
    await rollupExpiredClicks({ now });
    expect((await listDailyClickCounts({ offerId: affiliateId }))[0]?.clicks).toBe(3);
    expect((await listDailyClickCounts({ offerId: directId }))[0]?.clicks).toBe(3);

    // One day later, the 2026-08-27 BST-midnight click rolls up into its London day.
    await rollupExpiredClicks({ now: new Date("2026-11-26T00:05:00Z") });
    expect((await listOutboundClicks({ offerId: affiliateId })).map((click) => click.clickedAt.toISOString())).toEqual([
      "2026-11-24T12:00:00.000Z",
    ]);
    expect((await listDailyClickCounts({ offerId: affiliateId })).map(({ day, clicks }) => ({ day, clicks }))).toEqual([
      { day: "2026-08-25", clicks: 3 },
      { day: "2026-08-26", clicks: 1 },
      { day: "2026-08-27", clicks: 1 },
    ]);
  });
});
