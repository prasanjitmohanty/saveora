// Feed Source configuration. Ingestion only runs for sources registered here
// and marked enabled; pausing is operational state kept in the database.
//
// The file is JSON, read from INGESTION_SOURCES_FILE (default
// config/ingestion-sources.json), so deployments and the e2e suite can register
// different sources without code changes:
//   { "sources": [{ "key", "name", "enabled", "adapter": { "type": "fixture-file", "path" },
//       "mode": "full" | "delta", "retailers": { advertiserId: retailerSlug },
//       "categories": { partnerCategory: categorySlug },
//       "trackingDomains": ["track.network.example"] }] }
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { SourceAdapter } from "./adapter";
import { fixtureFileAdapter } from "./fixture-feed";

export const DEFAULT_SOURCES_FILE = "config/ingestion-sources.json";

/** Adapters a Feed Source can use. Add a network adapter type here once #3 approves a network. */
export type AdapterConfig = { type: "fixture-file"; path: string };

export type SourceDefinition = {
  /** Stable key; also the `source` of the Retailer Offers this source imports. */
  key: string;
  name: string;
  enabled: boolean;
  adapter: AdapterConfig;
  /**
   * A `full` feed lists every current offer, so offers missing from it are
   * marked unavailable; a `delta` feed only lists changes.
   */
  mode: "full" | "delta";
  /** Network advertiser id → catalog retailer slug. */
  retailers: Record<string, string>;
  /** Partner category label → controlled taxonomy category slug. */
  categories: Record<string, string>;
  /**
   * Hosts (and their subdomains) of the network's tracking links. An imported
   * offer's Affiliate Link is followed only when it is on one of these; without
   * any, its offers fall back to Direct Retailer Links.
   */
  trackingDomains: string[];
};

/**
 * The query parameter each network adapter's tracking links take for the
 * platform's own click reference (e.g. Awin's `clickref`), or null when the
 * network has none. The fixture network stands in for Awin.
 */
export const clickReferenceParameters: Record<AdapterConfig["type"], string | null> = {
  "fixture-file": "clickref",
};

const KEY_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}$/;
// Keys already used as the `source` of non-feed Retailer Offers.
const RESERVED_KEYS = new Set(["manual", "fixture"]);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringMap(value: unknown, label: string): Record<string, string> {
  if (value === undefined) return {};
  if (!isObject(value) || !Object.values(value).every((entry) => typeof entry === "string" && entry.trim())) {
    throw new Error(`${label} must map text to text`);
  }
  return Object.fromEntries(Object.entries(value).map(([from, to]) => [from.trim(), (to as string).trim()]));
}

const HOST_PATTERN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

function hostList(value: unknown, label: string): string[] {
  if (value === undefined) return [];
  const hosts = Array.isArray(value) ? value.map((entry) => (typeof entry === "string" ? entry.trim().toLowerCase() : "")) : null;
  if (!hosts || !hosts.every((host) => HOST_PATTERN.test(host))) {
    throw new Error(`${label} must list host names, e.g. "track.network.example"`);
  }
  return hosts;
}

/** Validates Feed Source configuration. Throws with the first problem found. */
export function parseSourceConfig(content: string): SourceDefinition[] {
  let config: unknown;
  try {
    config = JSON.parse(content);
  } catch {
    throw new Error("Feed Source configuration is not valid JSON");
  }
  if (!isObject(config) || !Array.isArray(config.sources)) {
    throw new Error("Feed Source configuration must have a list of sources");
  }
  const keys = new Set<string>();
  return config.sources.map((source, index): SourceDefinition => {
    const where = `Feed Source ${index + 1}`;
    if (!isObject(source)) throw new Error(`${where} must be an object`);
    const key = source.key;
    if (typeof key !== "string" || !KEY_PATTERN.test(key) || RESERVED_KEYS.has(key)) {
      throw new Error(`${where} needs a key of lower-case letters, digits and hyphens (not "manual" or "fixture")`);
    }
    if (keys.has(key)) throw new Error(`Feed Source "${key}" is configured twice`);
    keys.add(key);
    if (typeof source.name !== "string" || !source.name.trim()) throw new Error(`Feed Source "${key}" needs a name`);
    if (typeof source.enabled !== "boolean") throw new Error(`Feed Source "${key}" must say whether it is enabled`);
    const adapter = source.adapter;
    if (!isObject(adapter) || adapter.type !== "fixture-file" || typeof adapter.path !== "string" || !adapter.path) {
      throw new Error(`Feed Source "${key}" needs a supported adapter (fixture-file with a path)`);
    }
    if (source.mode !== "full" && source.mode !== "delta") {
      throw new Error(`Feed Source "${key}" mode must be "full" or "delta"`);
    }
    return {
      key,
      name: source.name.trim(),
      enabled: source.enabled,
      adapter: { type: "fixture-file", path: adapter.path },
      mode: source.mode,
      retailers: stringMap(source.retailers, `Feed Source "${key}" retailers`),
      categories: stringMap(source.categories, `Feed Source "${key}" categories`),
      trackingDomains: hostList(source.trackingDomains, `Feed Source "${key}" trackingDomains`),
    };
  });
}

/** The configured Feed Sources, read afresh so configuration changes apply to the next run. */
export async function loadSourceDefinitions(): Promise<SourceDefinition[]> {
  const file = process.env.INGESTION_SOURCES_FILE || DEFAULT_SOURCES_FILE;
  const content = await readFile(path.resolve(/* turbopackIgnore: true */ process.cwd(), file), "utf8");
  return parseSourceConfig(content);
}

export function adapterFor(source: SourceDefinition): SourceAdapter {
  switch (source.adapter.type) {
    case "fixture-file":
      return fixtureFileAdapter({ path: source.adapter.path });
  }
}
