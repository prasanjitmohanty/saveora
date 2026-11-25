// What click-through and commission reconciliation need to know about a Feed
// Source's affiliate program: its name, advertiser -> retailer mappings, the
// hosts its tracking links may use, and its click reference parameter.
import { clickReferenceParameters, loadSourceDefinitions } from "./config";

export type AffiliateProgram = {
  sourceKey: string;
  sourceName: string;
  /** Retailers the source's advertisers are mapped to. */
  retailerSlugs: string[];
  /** Network advertiser id -> catalog retailer slug. */
  advertiserRetailers: Record<string, string>;
  trackingDomains: string[];
  clickReferenceParameter: string | null;
};

/** The affiliate program of a registered Feed Source (enabled or not), or null when the key isn't registered. */
export async function getAffiliateProgram(sourceKey: string): Promise<AffiliateProgram | null> {
  const source = (await loadSourceDefinitions()).find((candidate) => candidate.key === sourceKey);
  if (!source) return null;
  return {
    sourceKey: source.key,
    sourceName: source.name,
    retailerSlugs: [...new Set(Object.values(source.retailers))],
    advertiserRetailers: { ...source.retailers },
    trackingDomains: source.trackingDomains,
    clickReferenceParameter: clickReferenceParameters[source.adapter.type],
  };
}

/** All registered Feed Sources as affiliate programs, for owner reporting. */
export async function listAffiliatePrograms(): Promise<AffiliateProgram[]> {
  const sources = await loadSourceDefinitions();
  return sources.map((source) => ({
    sourceKey: source.key,
    sourceName: source.name,
    retailerSlugs: [...new Set(Object.values(source.retailers))],
    advertiserRetailers: { ...source.retailers },
    trackingDomains: source.trackingDomains,
    clickReferenceParameter: clickReferenceParameters[source.adapter.type],
  }));
}
