// Deterministic Feed Source data for local development and the e2e suite: the
// pilot fixture feed (feeds/pilot-feed.json) stands in for an affiliate
// network until one is approved. Retailers, brands and identifiers are fictional.
import { runFeedSource, type ImportRunResult } from "./index";

export const PILOT_SOURCE_KEY = "pilot-fixture-feed";

/** Imports the pilot fixture feed through the module's public interface. Safe to repeat. */
export async function seedFeedSources(): Promise<ImportRunResult> {
  return runFeedSource(PILOT_SOURCE_KEY);
}
