// Deterministic Feed Source data for local development and the e2e suite: the
// pilot fixture feed (feeds/pilot-feed.json) stands in for an affiliate
// network until one is approved. Retailers, brands and identifiers are fictional.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseFixtureFeed } from "./fixture-feed";
import { getFeedSource, runFeedSource, type ImportRunResult, type SourceAdapter } from "./index";

export const PILOT_SOURCE_KEY = "pilot-fixture-feed";

/** Imports the pilot fixture feed through the module's public interface. Safe to repeat. */
export async function seedFeedSources(): Promise<ImportRunResult> {
  return runFeedSource(PILOT_SOURCE_KEY);
}

/** Development-only demo source (config/ingestion-sources.json); the e2e suite builds its own Deals. */
export const DEMO_SOURCE_KEY = "demo-fixture-feed";
const DEMO_FEED_PATH = "src/modules/ingestion/feeds/demo-feed.json";
const DAY_MS = 24 * 60 * 60 * 1000;
/** Days of daily Import Runs at the earlier price before each drop: enough to establish it under the Deal Rules. */
const ESTABLISHED_DAYS = 20;

/**
 * The demo feed's earlier prices: each record was offered at `earlierPrice`
 * until `droppedDaysAgo` days ago, then at its price in demo-feed.json.
 * Records not listed have always had their current price (non-Deal alternatives).
 */
const demoPriceHistory: Record<string, { earlierPrice: string; droppedDaysAgo: number }> = {
  "DM-NIMBUS-NG": { earlierPrice: "449.00", droppedDaysAgo: 2 },
  "DM-ARCLITE-KT": { earlierPrice: "899.00", droppedDaysAgo: 4 },
  "DM-CORVID65-NG": { earlierPrice: "1699.00", droppedDaysAgo: 1 },
  "DM-SOUNDWAVE-HH": { earlierPrice: "79.99", droppedDaysAgo: 3 },
  "DM-MIXER-HH": { earlierPrice: "249.00", droppedDaysAgo: 5 },
  "DM-GRINDER-NG": { earlierPrice: "69.00", droppedDaysAgo: 0 },
  // A Bundle, compared only with its own earlier price.
  "DM-GRINDER-TWIN-NG": { earlierPrice: "119.00", droppedDaysAgo: 2 },
  "DM-DRILL-KT": { earlierPrice: "119.00", droppedDaysAgo: 6 },
  "DM-JACKET-CN": { earlierPrice: "120.00", droppedDaysAgo: 2 },
  // 5% off: a price drop too small for a Deal.
  "DM-JUMPER-CN": { earlierPrice: "60.00", droppedDaysAgo: 3 },
  "DM-SHOES-HH": { earlierPrice: "110.00", droppedDaysAgo: 1 },
  "DM-BELT-CN": { earlierPrice: "35.00", droppedDaysAgo: 4 },
};

/** The demo feed as it read `daysAgo` days ago, replayed through the fixture parser. */
function demoFeedAsOf(content: string, daysAgo: number, fetchedAt: Date): SourceAdapter {
  const feed = JSON.parse(content) as { records: { id: string; price: string }[] };
  const records = feed.records.map((record) => {
    const history = demoPriceHistory[record.id];
    return history && daysAgo > history.droppedDaysAgo ? { ...record, price: history.earlierPrice } : record;
  });
  const replayed = JSON.stringify({ ...feed, records });
  return {
    async fetch() {
      return {
        ...parseFixtureFeed(replayed),
        location: `${DEMO_FEED_PATH} (as of ${daysAgo} days earlier)`,
        fetchedAt,
        contentHash: createHash("sha256").update(replayed).digest("hex"),
      };
    },
  };
}

/**
 * Loads the demo feed so several categories show Deals locally (with the
 * PROVISIONAL Deal Rules). The first time, it replays the feed's price
 * history as backdated daily Import Runs — real Price Observations, never
 * written directly — ending with a run now; afterwards it only runs the feed
 * again, refreshing the 24-hour verification. Safe to repeat.
 */
export async function seedDemoDeals(now: Date = new Date()): Promise<ImportRunResult> {
  const source = await getFeedSource(DEMO_SOURCE_KEY);
  if (!source) throw new Error(`Feed Source "${DEMO_SOURCE_KEY}" is not registered in configuration.`);
  if (!source.lastRun) {
    const content = await readFile(path.resolve(process.cwd(), DEMO_FEED_PATH), "utf8");
    const start = ESTABLISHED_DAYS + Math.max(...Object.values(demoPriceHistory).map((entry) => entry.droppedDaysAgo));
    for (let daysAgo = start; daysAgo >= 1; daysAgo--) {
      const fetchedAt = new Date(now.getTime() - daysAgo * DAY_MS);
      const result = await runFeedSource(DEMO_SOURCE_KEY, {
        now: fetchedAt,
        adapter: demoFeedAsOf(content, daysAgo, fetchedAt),
      });
      if (result.status !== "succeeded") throw new Error(`Replaying the demo feed failed: ${JSON.stringify(result)}`);
    }
  }
  return runFeedSource(DEMO_SOURCE_KEY, { now });
}
