// Public interface of the ingestion module: Feed Sources (registered in
// configuration, see ./config.ts), their source adapters, and Import Runs that
// create or update Products and Retailer Offers through the catalog.
//
// Only the fixture file adapter exists: no affiliate network is approved yet
// (#3). A network adapter is added once one is (see ./adapter.ts).
export { getAffiliateProgram, listAffiliatePrograms, type AffiliateProgram } from "./affiliate-programs";
export { FeedError, type FeedEntry, type FetchedFeed, type SourceAdapter } from "./adapter";
export { DEFAULT_SOURCES_FILE, type SourceDefinition } from "./config";
export { FIXTURE_FEED_FORMAT } from "./fixture-feed";
export {
  getFeedSource,
  getImportRun,
  listFeedSources,
  pauseFeedSource,
  resumeFeedSource,
  runEnabledFeedSources,
  runFeedSource,
  UnknownFeedSourceError,
  type FeedSourceDetails,
  type FeedSourceOverview,
  type ImportRejectionView,
  type ImportRunCounts,
  type ImportRunDetails,
  type ImportRunResult,
  type ImportRunSummary,
  type RunOptions,
} from "./ingestion";
export { adapterTypeLabels, feedModeLabels, feedSourceStatus, importRunStatusLabels } from "./presentation";
export { importRunStatuses, type ImportRunStatus } from "./schema";
export { type SourceRecord, type SourceRecordFields } from "./source-record";
