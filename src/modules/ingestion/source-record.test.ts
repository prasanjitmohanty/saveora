import { describe, expect, it } from "vitest";
import { normaliseSourceRecord, type SourceRecordFields } from "./source-record";

const feed = { network: "fixture", feedId: "pilot" };

function fields(overrides: Partial<SourceRecordFields> = {}): SourceRecordFields {
  return {
    merchantProductId: "NG-1001",
    advertiserId: "1001",
    gtin: "5012345678931",
    mpn: "LP-EB-WHT",
    brand: "Lumio",
    title: "Pulse Wireless Earbuds",
    landingUrl: "https://www.northgate-electricals.example/p/lumio-pulse",
    trackingUrl: "https://track.fixture-network.example/c?id=NG-1001",
    condition: "new",
    currentPrice: "79.99",
    currency: "GBP",
    availability: "in_stock",
    deliveryRegions: ["england", "wales"],
    ...overrides,
  };
}

function reasons(result: ReturnType<typeof normaliseSourceRecord>): string[] {
  return result.ok ? [] : result.reasons;
}

describe("normaliseSourceRecord", () => {
  it("normalises a complete record into money, stock status, regions and instants", () => {
    const result = normaliseSourceRecord(
      fields({
        variantGroupId: "LP-EB",
        description: "  True wireless earbuds  ",
        imageUrl: "https://img.fixture-network.example/ng-1001.jpg",
        size: "",
        colour: "White",
        partnerCategory: "Electronics > Audio",
        wasPrice: "£99.99",
        stockQuantity: "12",
        deliveryCost: "3.5",
        promotionText: "Save £20 until 31 December",
        offerExpiresAt: "2026-12-31T23:59:00Z",
        sourceLastUpdatedAt: "2026-11-20T08:00:00+00:00",
      }),
      feed,
    );

    expect(result).toEqual({
      ok: true,
      record: {
        recordId: "1001:NG-1001",
        network: "fixture",
        feedId: "pilot",
        advertiserId: "1001",
        merchantProductId: "NG-1001",
        variantGroupId: "LP-EB",
        gtin: "5012345678931",
        mpn: "LP-EB-WHT",
        brand: "Lumio",
        title: "Pulse Wireless Earbuds",
        description: "True wireless earbuds",
        imageUrl: "https://img.fixture-network.example/ng-1001.jpg",
        landingUrl: "https://www.northgate-electricals.example/p/lumio-pulse",
        trackingUrl: "https://track.fixture-network.example/c?id=NG-1001",
        size: null,
        colour: "White",
        condition: "new",
        partnerCategory: "Electronics > Audio",
        currentPrice: { amountMinor: 7999, currency: "GBP" },
        wasPrice: { amountMinor: 9999, currency: "GBP" },
        stockStatus: "in_stock",
        stockQuantity: 12,
        deliveryCost: { amountMinor: 350, currency: "GBP" },
        deliveryRegions: ["england", "wales"],
        promotionText: "Save £20 until 31 December",
        offerExpiresAt: new Date("2026-12-31T23:59:00Z"),
        sourceLastUpdatedAt: new Date("2026-11-20T08:00:00Z"),
        voucher: null,
        cashback: null,
        bundleItems: null,
      },
    });
  });

  it("reports every problem with a malformed record", () => {
    const result = normaliseSourceRecord(
      fields({
        merchantProductId: "",
        brand: " ",
        title: "",
        gtin: "5012345678932",
        currentPrice: "79,99",
        availability: "sometimes",
        deliveryRegions: ["england", "isle of man"],
        offerExpiresAt: "next week",
        trackingUrl: "http://track.fixture-network.example/c",
      }),
      feed,
    );

    expect(result.ok).toBe(false);
    expect(reasons(result)).toEqual([
      "Merchant product id is missing",
      "Brand is missing",
      "Title is missing",
      "GTIN 5012345678932 is not a valid GTIN",
      "Current price “79,99” is not an amount like 129.99",
      "Availability “sometimes” is not recognised",
      "Delivery region “isle of man” is not recognised",
      "Tracking link must be an https URL",
      "Offer expiry “next week” is not a date and time",
    ]);
  });

  it("excludes items that are not new", () => {
    expect(reasons(normaliseSourceRecord(fields({ condition: "refurbished" }), feed))).toEqual([
      "Condition is “refurbished”; only new items are listed",
    ]);
    expect(reasons(normaliseSourceRecord(fields({ condition: undefined }), feed))).toEqual(["Condition is missing"]);
  });

  it("rejects prices that are not in pounds sterling", () => {
    expect(reasons(normaliseSourceRecord(fields({ currency: "EUR" }), feed))).toEqual([
      "Currency EUR is not supported; only GBP prices are accepted",
    ]);
  });

  it("drops a was price that is not higher than the current price", () => {
    const result = normaliseSourceRecord(fields({ wasPrice: "79.99" }), feed);
    expect(result.ok && result.record.wasPrice).toBeNull();
  });

  it("maps feed availability vocabularies and UK-wide delivery to the catalog's terms", () => {
    const status = (availability: string) => {
      const result = normaliseSourceRecord(fields({ availability }), feed);
      return result.ok ? result.record.stockStatus : reasons(result);
    };
    expect(status("in stock")).toBe("in_stock");
    expect(status("OUT_OF_STOCK")).toBe("out_of_stock");
    expect(status("limited availability")).toBe("low_stock");
    expect(status("backorder")).toBe("preorder");

    const regions = normaliseSourceRecord(fields({ deliveryRegions: ["GB"] }), feed);
    expect(regions.ok && regions.record.deliveryRegions).toEqual(["england", "scotland", "wales", "northern_ireland"]);
  });

  it("keeps GTINs in their normalised form and accepts an MPN without a GTIN", () => {
    const result = normaliseSourceRecord(fields({ gtin: " 50123 45678931 ", mpn: "LP-EB-WHT" }), feed);
    expect(result.ok && result.record.gtin).toBe("5012345678931");
    const noGtin = normaliseSourceRecord(fields({ gtin: "" }), feed);
    expect(noGtin.ok && noGtin.record.gtin).toBeNull();
  });

  it("keeps a voucher's stated terms: only an explicit everyone is unrestricted, and only yes or no is stated", () => {
    const voucher = (overrides: Partial<SourceRecordFields>) => {
      const result = normaliseSourceRecord(fields({ voucherCode: "SAVE10", ...overrides }), feed);
      return result.ok ? result.record.voucher : reasons(result);
    };
    expect(
      voucher({
        voucherDiscount: "10%",
        voucherMinimumSpend: "50",
        voucherEligibility: "All customers",
        voucherStackable: "Yes",
        voucherExpiresAt: "2026-12-31T23:59:00Z",
      }),
    ).toEqual({
      code: "SAVE10",
      discount: { kind: "percent", percent: 10 },
      minimumSpend: { amountMinor: 5000, currency: "GBP" },
      eligibility: { audience: "everyone" },
      stackable: "yes",
      terms: null,
      expiresAt: new Date("2026-12-31T23:59:00Z"),
    });
    expect(voucher({ voucherEligibility: "new-customers" })).toMatchObject({
      eligibility: { audience: "restricted", restriction: "New customers only" },
    });
    expect(voucher({ voucherEligibility: "Blue Light card holders", voucherStackable: "maybe" })).toMatchObject({
      discount: null,
      eligibility: { audience: "restricted", restriction: "Blue Light card holders" },
      stackable: "not_stated",
    });
    expect(voucher({})).toMatchObject({ eligibility: { audience: "not_stated" }, stackable: "not_stated" });
  });

  it("rejects promotion and Bundle data it can't read, with reasons", () => {
    const result = normaliseSourceRecord(
      fields({
        voucherDiscount: "ten percent",
        cashbackAmount: "150%",
        bundleItems: [{ gtin: "5012345678932", quantity: "2" }, { brand: "Lumio", quantity: "0" }],
      }),
      feed,
    );
    expect(reasons(result)).toEqual([
      "Voucher discount “ten percent” is not an amount like 5.00 or a percentage like 10%",
      "Voucher terms are given without a voucher code",
      "Cashback “150%” is not an amount like 20.00 or a percentage like 5%",
      "Bundle item 1 GTIN 5012345678932 is not a valid GTIN",
      "Bundle item 2 needs a GTIN, or a brand and MPN",
      "Bundle item 2 quantity “0” is not a whole number from 1 to 99",
    ]);
    expect(reasons(normaliseSourceRecord(fields({ bundleItems: [{ gtin: "5012345678931" }] }), feed))).toEqual([
      "A Bundle must include more than one item",
    ]);
  });
});
