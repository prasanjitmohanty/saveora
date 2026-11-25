import type { Page } from "@playwright/test";
import { exactName, listedName, type FeedRecord } from "./feeds";

/** Searches the public catalog, as a shopper would from the search box. */
export async function searchFor(page: Page, query: string): Promise<void> {
  await page.goto(`/search?q=${encodeURIComponent(query)}`);
}

/**
 * Opens the public Product page of a record's Product by searching for its
 * exact name: it is listed as a Deal or, without one, as a Product match.
 */
export async function openListedProduct(page: Page, record: FeedRecord): Promise<void> {
  await searchFor(page, exactName(record));
  await page.getByRole("link", { name: listedName(record) }).first().click();
  await page.waitForURL(/\/products\//);
}
