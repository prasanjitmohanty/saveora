import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { closeDb } from "@/db/client";
import { resolveOfferReport, submitOfferReport } from "@/modules/catalog";
import { followOfferLink, listOutboundClicks, rollupExpiredClicks } from "@/modules/clicks";
import { runFeedSource } from "@/modules/ingestion";
import { COMMISSION_REPORT_FORMAT, importCommissionReport, listCommissionsBySource } from "@/modules/reporting";
import { signInAsNewEditor } from "./support/editor";
import { feedRecord, harbourHomeRecord, writeFeed } from "./support/feeds";
import { openListedProduct } from "./support/search";

test.afterAll(async () => {
  await closeDb();
});

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
}

function offerRow(page: Page, retailer: string) {
  return page.getByRole("table", { name: "Retailer offers" }).getByRole("row").filter({ hasText: retailer });
}

function offerIdOf(href: string): string {
  const match = /^\/go\/([0-9a-f-]{36})$/.exec(href);
  if (!match) throw new Error(`Not a click-through href: ${href}`);
  return match[1]!;
}

test.describe("Affiliate commission reconciliation and owner reporting", () => {
  test("restricts owner reporting to the owner role (least privilege)", async ({ page }) => {
    await signInAsNewEditor(page, "editor");
    const response = await page.goto("/editor/reporting");
    expect(response?.status()).toBe(403);
  });

  test("reconciles pending -> approved -> reversed commissions idempotently, combines raw + rolled-up clicks, and displays owner metrics", async ({
    page,
  }) => {
    const suffix = randomUUID().slice(0, 8);
    const affiliate = feedRecord({ title: `Commission Speaker ${suffix}`, category: "Audio" });
    const direct = harbourHomeRecord(affiliate, { tracking_link: null });
    await writeFeed("e2e-commissions", [affiliate, direct]);
    expect(await runFeedSource("e2e-commissions")).toMatchObject({ status: "succeeded", counts: { rejected: 0 } });

    await openListedProduct(page, affiliate);
    const affiliateId = offerIdOf(
      (await offerRow(page, "Northgate Electricals").getByRole("link", { name: /^View at / }).getAttribute("href"))!,
    );
    const directId = offerIdOf(
      (await offerRow(page, "Harbour Home").getByRole("link", { name: /^View at / }).getAttribute("href"))!,
    );

    // Record both historical (>90 days, rolled up) and recent raw clicks for aggregate reporting.
    await followOfferLink(affiliateId, { record: true, now: new Date("2026-07-10T10:00:00Z") });
    await followOfferLink(affiliateId, { record: true, now: new Date("2026-11-10T10:00:00Z") });
    await followOfferLink(directId, { record: true, now: new Date("2026-11-10T11:00:00Z") });
    await rollupExpiredClicks({ now: new Date("2026-11-25T12:00:00Z") });

    const recentClicks = await listOutboundClicks({ offerId: affiliateId });
    const clickRef = recentClicks[0]!.clickReference!;
    expect(clickRef).toMatch(/^[0-9a-f]{32}$/);

    // Also submit & resolve one invalid shopper report so the invalid-report rate is exercised.
    const reported = await submitOfferReport({ offerId: affiliateId, reason: "wrong_price", details: "False alarm" });
    expect(reported.ok).toBe(true);
    if (reported.ok) {
      await resolveOfferReport(
        reported.reportId,
        { resolution: "invalid_report", note: "Price matched retailer." },
        { id: "e2e-editor", name: "E2E Editor" },
      );
    }

    const actor = { id: "e2e-owner", name: "E2E Owner" };
    const txPending = `TX-PEND-${suffix}`;
    const txApprove = `TX-APPR-${suffix}`;
    const txReverse = `TX-REV-${suffix}`;
    const txPartial = `TX-PART-${suffix}`;

    // First import: all four commissions start as pending (0 confirmed earnings).
    const firstReport = JSON.stringify({
      format: COMMISSION_REPORT_FORMAT,
      period_start: "2026-11-01",
      period_end: "2026-11-30",
      transactions: [
        {
          transaction_id: txPending,
          advertiser_id: "2001",
          status: "pending",
          commission: "15.00",
          currency: "GBP",
          occurred_at: "2026-11-10T12:00:00Z",
          click_reference: clickRef,
        },
        {
          transaction_id: txApprove,
          advertiser_id: "2001",
          status: "pending",
          commission: "20.00",
          currency: "GBP",
          occurred_at: "2026-11-11T12:00:00Z",
        },
        {
          transaction_id: txReverse,
          advertiser_id: "2001",
          status: "approved",
          commission: "10.00",
          currency: "GBP",
          occurred_at: "2026-11-12T12:00:00Z",
        },
        {
          transaction_id: txPartial,
          advertiser_id: "2001",
          status: "approved",
          commission: "8.00",
          currency: "GBP",
          occurred_at: "2026-11-13T12:00:00Z",
        },
        {
          transaction_id: `TX-PII-${suffix}`,
          advertiser_id: "2001",
          status: "approved",
          commission: "50.00",
          currency: "GBP",
          occurred_at: "2026-11-14T12:00:00Z",
          ip_address: "198.51.100.1",
        },
      ],
    });
    const run1 = await importCommissionReport({ sourceKey: "e2e-commissions", reportJson: firstReport, actor });
    expect(run1).toMatchObject({
      ok: true,
      counts: { records: 5, created: 4, updated: 0, unchanged: 0, rejected: 1 },
    });

    // Duplicate report import is idempotent: 0 created, 0 updated, 4 unchanged.
    const runDup = await importCommissionReport({ sourceKey: "e2e-commissions", reportJson: firstReport, actor });
    expect(runDup).toMatchObject({
      ok: true,
      counts: { records: 5, created: 0, updated: 0, unchanged: 4, rejected: 1 },
    });

    // Second period update: txApprove transitions pending -> approved; txReverse is fully reversed; txPartial has £3 reversed.
    const secondReport = JSON.stringify({
      format: COMMISSION_REPORT_FORMAT,
      period_start: "2026-11-01",
      period_end: "2026-11-30",
      transactions: [
        {
          transaction_id: txPending,
          advertiser_id: "2001",
          status: "pending",
          commission: "15.00",
          currency: "GBP",
          occurred_at: "2026-11-10T12:00:00Z",
        },
        {
          transaction_id: txApprove,
          advertiser_id: "2001",
          status: "approved",
          commission: "20.00",
          currency: "GBP",
          occurred_at: "2026-11-11T12:00:00Z",
        },
        {
          transaction_id: txReverse,
          advertiser_id: "2001",
          status: "reversed",
          commission: "10.00",
          currency: "GBP",
          occurred_at: "2026-11-12T12:00:00Z",
        },
        {
          transaction_id: txPartial,
          advertiser_id: "2001",
          status: "reversed",
          commission: "8.00",
          reversed_amount: "3.00",
          currency: "GBP",
          occurred_at: "2026-11-13T12:00:00Z",
        },
      ],
    });
    const run2 = await importCommissionReport({ sourceKey: "e2e-commissions", reportJson: secondReport, actor });
    expect(run2).toMatchObject({
      ok: true,
      counts: { records: 4, created: 0, updated: 3, unchanged: 1, rejected: 0 },
    });

    // Verify persisted click_reference anonymously linked txPending to affiliateId.
    const stored = await listCommissionsBySource("e2e-commissions");
    expect(stored.find((row) => row.networkTransactionId === txPending)?.offerId).toBe(affiliateId);

    // Owner signs in and inspects /editor/reporting.
    await signInAsNewEditor(page, "owner");
    await page.getByRole("navigation", { name: "Editor console" }).getByRole("link", { name: "Owner reporting" }).click();
    await expect(page).toHaveURL(/\/editor\/reporting$/);
    await expect(page).toHaveTitle("Owner reporting | Saveora editor console");
    await expectNoAxeViolations(page);

    // Non-guarantee & ranking-independence disclosure is visible.
    await expect(page.getByRole("main")).toContainText("no individual click guarantees a commission");
    await expect(page.getByRole("main")).toContainText("commission never affects public offer ranking");

    // Confirmed Affiliate Earnings for e2e-commissions: £20 approved + £10 approved (£10 rev) + £8 approved (£3 rev) = £25.00 net;
    // Pending £15.00 is kept separate!
    const programRow = page
      .getByRole("table", { name: "Clicks and commissions by retailer and affiliate program" })
      .getByRole("row")
      .filter({ hasText: "E2E commissions program" });
    await expect(programRow).toContainText("Northgate Electricals");
    // 2 affiliate clicks (1 rolled-up from July + 1 raw from November)
    await expect(programRow.getByRole("cell").nth(1)).toHaveText("2");
    await expect(programRow).toContainText("£15.00"); // pending
    await expect(programRow).toContainText("£38.00"); // approved gross
    await expect(programRow).toContainText("£13.00"); // reversed
    await expect(programRow).toContainText("£25.00"); // confirmed earnings

    // Offer freshness and invalid-report rate sections render.
    const quality = page.getByRole("region", { name: "Offer freshness, validity, and shopper reports" });
    await expect(quality).toContainText("Verified within 24 hours");
    await expect(quality).toContainText("Invalid-report rate");

    // Period filtering narrows clicks & commissions to November 2026 (excluding July's rolled-up click).
    await page.getByLabel("From (UK date)").fill("2026-11-01");
    await page.getByLabel("To (UK date)").fill("2026-11-30");
    await page.getByRole("button", { name: "Filter period" }).click();
    await expect(page).toHaveURL(/from=2026-11-01&to=2026-11-30/);
    const filteredRow = page
      .getByRole("table", { name: "Clicks and commissions by retailer and affiliate program" })
      .getByRole("row")
      .filter({ hasText: "E2E commissions program" });
    await expect(filteredRow.getByRole("cell").nth(1)).toHaveText("1");
    await expect(filteredRow).toContainText("£25.00");
  });
});
