// The source adapter boundary. Ingestion talks to every Feed Source through
// `SourceAdapter`, so adding an affiliate network means adding one adapter
// that maps the network's feed onto `SourceRecordFields`; matching,
// validation, publication rules and Import Runs stay the same.
//
// Only the fixture file adapter exists today: no affiliate network has been
// approved yet (issue #3). Add a network adapter (e.g. `awin-feed.ts`) and a
// matching `adapter.type` in the source configuration once #3 approves one.
import type { SourceRecordFields } from "./source-record";

/** One entry read from a feed: its fields, or the structural problems that stop it being read. */
export type FeedEntry =
  | { position: number; fields: SourceRecordFields }
  | { position: number; recordId?: string; problems: string[] };

/** A feed fetched in full, with platform-generated provenance. */
export type FetchedFeed = {
  network: string;
  feedId: string;
  /** Where the feed was read from (a file path or URL without credentials). */
  location: string;
  fetchedAt: Date;
  /** SHA-256 of the raw feed content. */
  contentHash: string;
  entries: FeedEntry[];
};

/**
 * Fetches a Feed Source's current data. Throws `FeedError` when the feed as a
 * whole can't be read or has the wrong shape; nothing is written in that case.
 */
export type SourceAdapter = { fetch(): Promise<FetchedFeed> };

export class FeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FeedError";
  }
}
