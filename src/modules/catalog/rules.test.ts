import { describe, expect, it } from "vitest";
import { checkRetailerUrl, normaliseGtin } from "./rules";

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
