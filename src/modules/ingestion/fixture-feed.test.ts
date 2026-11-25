import { describe, expect, it } from "vitest";
import { FeedError } from "./adapter";
import { parseFixtureFeed } from "./fixture-feed";

function feed(records: unknown[], overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ format: "saveora-fixture-feed/v1", network: "fixture", feed_id: "pilot", records, ...overrides });
}

describe("parseFixtureFeed", () => {
  it("maps fixture feed fields onto source record fields", () => {
    const parsed = parseFixtureFeed(
      feed([
        {
          id: "NG-1001",
          advertiser_id: 1001,
          item_group_id: "LP-EB",
          gtin: "5012345678931",
          mpn: "LP-EB-WHT",
          brand: "Lumio",
          title: "Pulse Wireless Earbuds",
          description: "True wireless earbuds",
          image_url: "https://img.fixture-network.example/ng-1001.jpg",
          link: "https://www.northgate-electricals.example/p/lumio-pulse",
          tracking_link: "https://track.fixture-network.example/c?id=NG-1001",
          size: null,
          colour: "White",
          condition: "new",
          category: "Electronics > Audio",
          price: "79.99",
          was_price: "99.99",
          currency: "GBP",
          availability: "in_stock",
          stock_quantity: 12,
          delivery_cost: "0.00",
          delivery_regions: "england, wales",
          delivery_excluded_regions: ["northern ireland"],
          delivery_costs: { wales: "1.50", england: 0 },
          delivery_restrictions: "Not available in Northern Ireland",
          vat_basis: "inc VAT",
          promotion: "Save £20",
          expires_at: "2026-12-31T23:59:00Z",
          last_updated: "2026-11-20T08:00:00Z",
          unknown_extra: "ignored",
        },
      ]),
    );

    expect(parsed.network).toBe("fixture");
    expect(parsed.feedId).toBe("pilot");
    expect(parsed.entries).toEqual([
      {
        position: 1,
        fields: {
          merchantProductId: "NG-1001",
          advertiserId: "1001",
          variantGroupId: "LP-EB",
          gtin: "5012345678931",
          mpn: "LP-EB-WHT",
          brand: "Lumio",
          title: "Pulse Wireless Earbuds",
          description: "True wireless earbuds",
          imageUrl: "https://img.fixture-network.example/ng-1001.jpg",
          landingUrl: "https://www.northgate-electricals.example/p/lumio-pulse",
          trackingUrl: "https://track.fixture-network.example/c?id=NG-1001",
          size: undefined,
          colour: "White",
          condition: "new",
          partnerCategory: "Electronics > Audio",
          currentPrice: "79.99",
          wasPrice: "99.99",
          currency: "GBP",
          availability: "in_stock",
          stockQuantity: "12",
          deliveryCost: "0.00",
          deliveryRegions: ["england", "wales"],
          excludedDeliveryRegions: ["northern ireland"],
          deliveryCosts: { wales: "1.50", england: "0" },
          deliveryRestrictions: "Not available in Northern Ireland",
          vatBasis: "inc VAT",
          promotionText: "Save £20",
          offerExpiresAt: "2026-12-31T23:59:00Z",
          sourceLastUpdatedAt: "2026-11-20T08:00:00Z",
        },
      },
    ]);
  });

  it("reports structurally broken records without failing the feed", () => {
    const parsed = parseFixtureFeed(
      feed(["not a record", { id: "A", price: { amount: 1 } }, { id: "B", delivery_costs: ["3.99"] }]),
    );
    expect(parsed.entries).toEqual([
      { position: 1, problems: ["Record is not an object"] },
      { position: 2, recordId: "A", problems: ["Field “price” must be text or a number"] },
      {
        position: 3,
        recordId: "B",
        problems: ["Field “delivery_costs” must map regions to amounts, like { \"scotland\": \"4.99\" }"],
      },
    ]);
  });

  it.each([
    ["unreadable JSON", "{ records: [", "The feed is not valid JSON"],
    ["another format", feed([], { format: "awin-csv" }), "The feed format is not saveora-fixture-feed/v1"],
    ["missing feed id", feed([], { feed_id: "" }), "The feed has no feed_id"],
    ["records that are not a list", feed([], { records: {} }), "The feed’s records are not a list"],
  ])("fails the whole feed for %s", (_case, content, message) => {
    expect(() => parseFixtureFeed(content)).toThrow(new FeedError(message));
  });
});
