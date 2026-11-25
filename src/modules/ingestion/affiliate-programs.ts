// What the click-through redirect needs to know about a Feed Source's
// affiliate program: which retailers it covers, the hosts its tracking links
// may use, and the parameter that carries the platform's click reference.
import { clickReferenceParameters, loadSourceDefinitions } from "./config";

export type AffiliateProgram = {
  sourceKey: string;
  /** Retailers the source's advertisers are mapped to. */
  retailerSlugs: string[];
  trackingDomains: string[];
  clickReferenceParameter: string | null;
};

/** The affiliate program of a registered Feed Source (enabled or not), or null when the key isn't registered. */
export async function getAffiliateProgram(sourceKey: string): Promise<AffiliateProgram | null> {
  const source = (await loadSourceDefinitions()).find((candidate) => candidate.key === sourceKey);
  if (!source) return null;
  return {
    sourceKey: source.key,
    retailerSlugs: [...new Set(Object.values(source.retailers))],
    trackingDomains: source.trackingDomains,
    clickReferenceParameter: clickReferenceParameters[source.adapter.type],
  };
}
