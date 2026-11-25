import type { Metadata } from "next";
import { connection } from "next/server";
import {
  DEAL_QUALITY_FULL_MARKS_PERCENT,
  FRESHNESS_HORIZON_DAYS,
  RANKING_WEIGHTS,
} from "@/modules/catalog";

export const metadata: Metadata = {
  title: "How we rank Deals",
  description: "How Saveora decides which Retailer Offers are Deals and the order Deals are listed in.",
  alternates: { canonical: "/how-we-rank" },
};

const percent = (weight: number) => `${Math.round(weight * 100)}%`;

export default async function HowWeRankPage() {
  // Rendered per request so its canonical URL uses the runtime SITE_URL.
  await connection();
  return (
    <article className="max-w-3xl">
      <h1 className="text-3xl font-bold tracking-tight">How we rank Deals</h1>
      <p className="mt-4">
        Commission never affects the order. Some retailer links are affiliate links, which may earn us commission if you
        buy; others are direct retailer links that earn us nothing. Both are ranked exactly the same way.
      </p>

      <h2 className="mt-8 text-xl font-semibold">What counts as a Deal</h2>
      <p className="mt-2">
        A Deal is a retailer offer whose current price we checked in the last 24 hours and whose saving meets the minimum
        percentage and amount for its category. The saving is measured against a price we observed for that offer
        ourselves, or a comparison price one of our Editors recorded with its source. A retailer’s own “was” price is
        never enough on its own. Other offers are shown only on a product’s page, at their current price.
      </p>

      <h2 className="mt-8 text-xl font-semibold">When you search</h2>
      <p className="mt-2">
        The closest matches come first: a product whose barcode (GTIN) or model number (MPN) is exactly what you typed,
        then a product whose exact name you typed, then products matching your words in their brand, model or title, then
        near matches such as partial words or small spelling mistakes.
      </p>

      <h2 className="mt-8 text-xl font-semibold">Recommended order</h2>
      <p className="mt-2">Without a search, Deals are ordered by a score that combines:</p>
      <ul className="mt-2 list-disc space-y-2 pl-6">
        <li>
          <strong>Verified saving ({percent(RANKING_WEIGHTS.dealQuality)})</strong>: bigger percentage savings score
          higher, up to {DEAL_QUALITY_FULL_MARKS_PERCENT}% off.
        </li>
        <li>
          <strong>Freshness ({percent(RANKING_WEIGHTS.freshness)})</strong>: newer price drops score higher, falling to
          nothing over {FRESHNESS_HORIZON_DAYS} days.
        </li>
        <li>
          <strong>Retailer reliability ({percent(RANKING_WEIGHTS.merchantReliability)})</strong>: the share of the
          retailer’s offers that pass our publication checks and were confirmed in the last 24 hours. Retailers with few
          offers start in the middle.
        </li>
      </ul>
      <p className="mt-4">
        You can also sort by newest Deals or by biggest verified saving. We don’t personalise the order.
      </p>

      <h2 className="mt-8 text-xl font-semibold">Delivery to your nation</h2>
      <p className="mt-2">
        We don’t detect your location. If you choose England, Scotland, Wales or Northern Ireland, we list only Deals
        whose retailer confirms delivery there, and show a delivered total (the item price plus the delivery charge) when
        the retailer states that charge. Delivery charges never change whether an offer is a Deal, its saving, or the
        order. Your choice is kept only in the page’s web address, not in a cookie.
      </p>
    </article>
  );
}
