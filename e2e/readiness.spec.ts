import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { closeDb } from "@/db/client";
import { pauseFeedSource, resumeFeedSource } from "@/modules/ingestion";

test.afterAll(async () => {
  await closeDb();
});

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
}

async function measureVitals(page: Page, url: string) {
  await page.addInitScript(() => {
    const win = window as unknown as { __lcp?: number; __cls?: number };
    win.__lcp = 0;
    win.__cls = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        win.__lcp = entry.startTime;
      }
    }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as Array<PerformanceEntry & { value?: number; hadRecentInput?: boolean }>) {
        if (!entry.hadRecentInput && typeof entry.value === "number") {
          win.__cls = (win.__cls ?? 0) + entry.value;
        }
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto(url, { waitUntil: "networkidle" });
  return page.evaluate(() => {
    const win = window as unknown as { __lcp?: number; __cls?: number };
    return { lcpMs: win.__lcp ?? 0, cls: win.__cls ?? 0 };
  });
}

test.describe("Production readiness and launch gates", () => {
  test("first-party /api/health monitors app + database separately from external feeds and sets no cookies", async ({
    request,
  }) => {
    const response = await request.get("/api/health");
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(response.headers()["x-robots-tag"]).toContain("noindex");
    expect(response.headers()["set-cookie"]).toBeUndefined();

    const body = await response.json();
    expect(body).toMatchObject({
      status: "ok",
      firstParty: { database: "ok" },
    });
    expect(typeof body.firstParty.latencyMs).toBe("number");
    expect(body.external).toHaveProperty("feeds");
    expect(["ok", "degraded", "unknown"]).toContain(body.external.feeds.status);
  });

  test("core public pages meet LCP <= 2.5 s, CLS <= 0.1, and search p95 < 500 ms", async ({ page, request }) => {
    for (const url of ["/", "/search", "/categories/technology", "/products/lumio-pulse-wireless-earbuds-white"]) {
      const vitals = await measureVitals(page, url);
      expect(vitals.lcpMs, `LCP on ${url}`).toBeLessThanOrEqual(2500);
      expect(vitals.cls, `CLS on ${url}`).toBeLessThanOrEqual(0.1);
    }

    // Measure 15 representative search requests; p95 must stay well under 500 ms.
    const latencies: number[] = [];
    const paths = [
      "/search?q=headphones",
      "/search?q=Lumio",
      "/categories/technology",
      "/search?sort=saving",
      "/search?region=england",
    ];
    for (let round = 0; round < 3; round++) {
      for (const path of paths) {
        const start = performance.now();
        const res = await request.get(path);
        expect(res.status()).toBe(200);
        latencies.push(performance.now() - start);
      }
    }
    latencies.sort((a, b) => a - b);
    const p95 = latencies[Math.ceil(0.95 * latencies.length) - 1]!;
    expect(p95).toBeLessThan(500);
  });

  test("core discovery and offer flows support keyboard-only navigation and meet WCAG 2.2 AA", async ({ page }) => {
    await page.goto("/");
    await expectNoAxeViolations(page);

    // First Tab lands on Skip to main content; Enter activates it cleanly.
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to main content" });
    await expect(skip).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main-content")).toBeFocused();

    // Search via keyboard without clicking.
    const searchBox = page.getByRole("search").getByRole("searchbox");
    await searchBox.focus();
    await page.keyboard.type("Lumio Pulse");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/search\?q=Lumio\+Pulse/);
    await expectNoAxeViolations(page);

    for (const path of ["/how-we-rank", "/affiliate-disclosure", "/contact"]) {
      await page.goto(path);
      await expectNoAxeViolations(page);
    }

    // Product page offers and click-through actions are keyboard-focusable and WCAG 2.2 AA clean.
    await page.goto("/products/lumio-pulse-wireless-earbuds-white");
    await expectNoAxeViolations(page);
    const retailerLink = page.getByRole("link", { name: /^View at / }).first();
    await retailerLink.focus();
    await expect(retailerLink).toBeFocused();
  });

  test("pausing ingestion independently leaves public browsing and health unaffected", async ({ request }) => {
    const actor = { id: "e2e-ops", name: "E2E Operator" };
    await pauseFeedSource("pilot-fixture-feed", actor);
    try {
      const health = await request.get("/api/health");
      expect(health.status()).toBe(200);
      const product = await request.get("/products/lumio-pulse-wireless-earbuds-white");
      expect(product.status()).toBe(200);
    } finally {
      await resumeFeedSource("pilot-fixture-feed", actor);
    }
  });
});
