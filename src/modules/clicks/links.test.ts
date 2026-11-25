import { describe, expect, it } from "vitest";
import type { AffiliateProgram } from "@/modules/ingestion";
import { isSpeculativeRequest } from "./clicks";
import { chooseOfferLink, destinationFor, type LinkCandidate } from "./links";

const program: AffiliateProgram = {
  sourceKey: "pilot-fixture-feed",
  sourceName: "Pilot fixture feed",
  retailerSlugs: ["northgate-electricals", "harbour-home"],
  advertiserRetailers: { "1001": "northgate-electricals", "1002": "harbour-home" },
  trackingDomains: ["track.fixture-network.example"],
  clickReferenceParameter: "clickref",
};

const offer = (overrides: Partial<LinkCandidate> = {}): LinkCandidate => ({
  retailer: {
    id: "00000000-0000-4000-8000-000000000001",
    slug: "northgate-electricals",
    name: "Northgate Electricals",
    approvedDomains: ["northgate-electricals.example"],
  },
  origin: "feed",
  source: "pilot-fixture-feed",
  retailerUrl: "https://northgate-electricals.example/p/jacket-1",
  affiliateUrl: "https://track.fixture-network.example/c?id=NG-1",
  ...overrides,
});

describe("chooseOfferLink", () => {
  it("chooses the Affiliate Link when the offer came from a covering Feed Source and both domains are approved", () => {
    expect(chooseOfferLink(offer(), program)).toEqual({
      kind: "affiliate",
      url: "https://track.fixture-network.example/c?id=NG-1",
      feedSourceKey: "pilot-fixture-feed",
      clickReferenceParameter: "clickref",
    });
  });

  it("allows subdomains of approved retailer and tracking domains", () => {
    const candidate = offer({
      retailerUrl: "https://shop.northgate-electricals.example/p/1",
      affiliateUrl: "https://uk.track.fixture-network.example/c?id=NG-1",
    });
    expect(chooseOfferLink(candidate, program)).toMatchObject({
      kind: "affiliate",
      url: "https://uk.track.fixture-network.example/c?id=NG-1",
    });
  });

  it("falls back to the Direct Retailer Link when there is no affiliate URL", () => {
    expect(chooseOfferLink(offer({ affiliateUrl: null }), program)).toEqual({
      kind: "direct",
      url: "https://northgate-electricals.example/p/jacket-1",
    });
  });

  it.each([
    ["the tracking link is off the network's approved domains", offer({ affiliateUrl: "https://evil.example/c?id=1" }), program],
    ["the tracking link is plain http", offer({ affiliateUrl: "http://track.fixture-network.example/c?id=1" }), program],
    ["the offer is manual rather than from a Feed Source", offer({ origin: "editor" }), program],
    ["the offer came from a different Feed Source", offer({ source: "other-feed" }), program],
    ["the Feed Source doesn't cover the offer's retailer", offer(), { ...program, retailerSlugs: ["harbour-home"] }],
    ["the Feed Source has no approved tracking domains", offer(), { ...program, trackingDomains: [] }],
    ["no affiliate program is registered", offer(), null],
  ])("falls back to the Direct Retailer Link when %s", (_case, candidate, candidateProgram) => {
    expect(chooseOfferLink(candidate, candidateProgram)).toEqual({
      kind: "direct",
      url: "https://northgate-electricals.example/p/jacket-1",
    });
  });

  it("marks the link unavailable when the retailer URL is missing", () => {
    expect(chooseOfferLink(offer({ retailerUrl: "  " }), program)).toEqual({
      kind: "unavailable",
      reason: "missing",
    });
  });

  it.each([
    ["off the retailer's approved domains", "https://lookalike-northgate.example/p/1"],
    ["plain http", "http://northgate-electricals.example/p/1"],
    ["carrying embedded credentials", "https://user:pass@northgate-electricals.example/p/1"],
    ["not a URL", "javascript:alert(1)"],
  ])("never follows even a valid Affiliate Link when the retailer URL is %s", (_case, retailerUrl) => {
    expect(chooseOfferLink(offer({ retailerUrl }), program)).toEqual({
      kind: "unavailable",
      reason: "unapproved",
    });
  });
});

describe("destinationFor", () => {
  it("appends the click reference parameter to an Affiliate Link while preserving existing parameters", () => {
    expect(
      destinationFor(
        {
          kind: "affiliate",
          url: "https://track.fixture-network.example/c?id=NG-1&utm=saveora",
          feedSourceKey: "pilot-fixture-feed",
          clickReferenceParameter: "clickref",
        },
        "abc123",
      ),
    ).toBe("https://track.fixture-network.example/c?id=NG-1&utm=saveora&clickref=abc123");
  });

  it("leaves the URL unchanged for direct links or when no click reference is supplied", () => {
    expect(destinationFor({ kind: "direct", url: "https://northgate-electricals.example/p/1" }, "abc123")).toBe(
      "https://northgate-electricals.example/p/1",
    );
    expect(
      destinationFor(
        {
          kind: "affiliate",
          url: "https://track.fixture-network.example/c?id=NG-1",
          feedSourceKey: "pilot-fixture-feed",
          clickReferenceParameter: "clickref",
        },
        null,
      ),
    ).toBe("https://track.fixture-network.example/c?id=NG-1");
  });
});

describe("isSpeculativeRequest", () => {
  it.each([
    ["Sec-Purpose", "prefetch"],
    ["Sec-Purpose", "prefetch;prerender"],
    ["Purpose", "prefetch"],
    ["X-Purpose", "preview"],
    ["X-Moz", "prefetch"],
  ])("identifies %s: %s as speculative", (header, value) => {
    expect(isSpeculativeRequest(new Headers({ [header]: value }))).toBe(true);
  });

  it("does not treat a normal navigation request as speculative", () => {
    expect(isSpeculativeRequest(new Headers({ "Sec-Fetch-Mode": "navigate" }))).toBe(false);
  });
});
