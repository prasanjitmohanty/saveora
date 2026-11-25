import { describe, expect, it } from "vitest";
import { parseSourceConfig } from "./config";

const source = {
  key: "pilot-fixture-feed",
  name: "Pilot fixture feed",
  enabled: true,
  adapter: { type: "fixture-file", path: "feeds/pilot.json" },
  mode: "full",
  retailers: { "1001": "northgate-electricals" },
  categories: { " Electronics > Audio ": " technology " },
};
const config = (...sources: unknown[]) => JSON.stringify({ sources });

describe("parseSourceConfig", () => {
  it("reads registered Feed Sources with their retailer and category mappings", () => {
    expect(parseSourceConfig(config(source))).toEqual([
      { ...source, categories: { "Electronics > Audio": "technology" }, trackingDomains: [] },
    ]);
  });

  it("reads the hosts an Affiliate Link from the source's network may use", () => {
    const [parsed] = parseSourceConfig(config({ ...source, trackingDomains: [" Track.Fixture-Network.example "] }));
    expect(parsed!.trackingDomains).toEqual(["track.fixture-network.example"]);
  });

  it.each([
    ["a reserved key", config({ ...source, key: "manual" }), /needs a key/],
    ["a repeated key", config(source, source), 'Feed Source "pilot-fixture-feed" is configured twice'],
    ["an unsupported adapter", config({ ...source, adapter: { type: "awin" } }), /needs a supported adapter/],
    ["an unknown mode", config({ ...source, mode: "sometimes" }), /mode must be "full" or "delta"/],
    ["a non-text mapping", config({ ...source, retailers: { "1001": 5 } }), /retailers must map text to text/],
    [
      "a tracking domain that isn't a host name",
      config({ ...source, trackingDomains: ["https://track.example/c"] }),
      /trackingDomains must list host names/,
    ],
  ])("rejects %s", (_case, content, message) => {
    expect(() => parseSourceConfig(content)).toThrow(message);
  });
});
