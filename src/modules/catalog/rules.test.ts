import { describe, expect, it } from "vitest";
import { assessProductMatch, checkRetailerUrl, normaliseGtin, type MatchCandidate } from "./rules";

describe("checkRetailerUrl", () => {
  const domains = ["northgate-electricals.example"];

  it.each([
    "https://northgate-electricals.example/p/123",
    "https://www.northgate-electricals.example/p/123?colour=black",
    "https://WWW.Northgate-Electricals.example./p/123",
  ])("accepts %s", (url) => {
    expect(checkRetailerUrl(url, domains)).toBe("ok");
  });

  it("rejects plain http", () => {
    expect(checkRetailerUrl("http://northgate-electricals.example/p/123", domains)).toBe("not_https");
  });

  it.each([
    "https://evil.example/p/123",
    "https://evilnorthgate-electricals.example/p/123",
    "https://northgate-electricals.example.evil.example/p/123",
    "https://northgate-electricals.example@evil.example/p/123",
  ])("rejects off-domain %s", (url) => {
    expect(checkRetailerUrl(url, domains)).toBe("off_domain");
  });

  it("rejects URLs with credentials even on the approved domain", () => {
    expect(checkRetailerUrl("https://user:pw@northgate-electricals.example/p", domains)).toBe("off_domain");
  });

  it.each(["", "northgate-electricals.example/p/123", "not a url"])("rejects invalid %j", (url) => {
    expect(checkRetailerUrl(url, domains)).toBe("invalid");
  });

  it("rejects every URL when the retailer has no approved domains", () => {
    expect(checkRetailerUrl("https://northgate-electricals.example/p", [])).toBe("off_domain");
  });
});

describe("normaliseGtin", () => {
  it.each([
    ["5012345678900", "5012345678900"],
    ["5 012345 678900", "5012345678900"],
    ["96385074", "96385074"],
    ["036000291452", "036000291452"],
    ["10012345678902", "10012345678902"],
  ])("accepts %j", (input, expected) => {
    expect(normaliseGtin(input)).toBe(expected);
  });

  it.each(["5012345678901", "12345", "50123456789001", "501234567890A", "123456789"])("rejects %j", (input) => {
    expect(normaliseGtin(input)).toBeNull();
  });
});

describe("assessProductMatch", () => {
  const headphones: MatchCandidate = {
    id: "p1",
    displayName: "Lumio Aero Wireless Headphones",
    brand: "Lumio",
    gtin: "5012345678900",
    mpn: "LAERO-BLK",
    variantAttributes: { Colour: "Midnight Black" },
  };
  const identity = {
    brand: "LUMIO",
    gtin: "05012345678900",
    mpn: "laero-blk",
    variantAttributes: { Color: "midnight black" },
  };

  it("matches exactly when identifiers and variant attributes agree, ignoring case and GTIN padding", () => {
    expect(assessProductMatch(identity, headphones, headphones)).toEqual({ kind: "exact", productId: "p1" });
    expect(assessProductMatch({ ...identity, gtin: null }, null, headphones)).toEqual({
      kind: "exact",
      productId: "p1",
    });
  });

  it("creates a new Product when no Product shares an identifier", () => {
    expect(assessProductMatch(identity, null, null)).toEqual({ kind: "new" });
  });

  it("holds a match with a conflicting variant attribute, brand or identifier for review", () => {
    expect(assessProductMatch({ ...identity, variantAttributes: { Colour: "White" } }, headphones, null)).toEqual({
      kind: "uncertain",
      productId: "p1",
      reason: "Matched Lumio Aero Wireless Headphones by GTIN, but Colour “White” differs from “Midnight Black”",
    });
    expect(assessProductMatch({ ...identity, brand: "Lumia", mpn: "X-1" }, headphones, null)).toEqual({
      kind: "uncertain",
      productId: "p1",
      reason:
        "Matched Lumio Aero Wireless Headphones by GTIN, but brand “Lumia” differs from “Lumio”; " +
        "MPN “X-1” differs from “LAERO-BLK”",
    });
  });

  it("holds a record whose GTIN and MPN point at different Products", () => {
    const kettle: MatchCandidate = { ...headphones, id: "p2", displayName: "Brewcraft Pour-Over Kettle" };
    expect(assessProductMatch(identity, headphones, kettle)).toEqual({
      kind: "uncertain",
      productId: "p1",
      reason: "GTIN matches Lumio Aero Wireless Headphones but brand and MPN match Brewcraft Pour-Over Kettle",
    });
  });

  it("never matches a record without a GTIN or MPN", () => {
    expect(assessProductMatch({ ...identity, gtin: null, mpn: null }, null, null)).toEqual({
      kind: "uncertain",
      productId: null,
      reason: "The source record has no GTIN or MPN, so it can’t be matched to a Product exactly",
    });
  });
});
