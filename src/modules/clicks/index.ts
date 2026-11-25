// Public interface of the clicks module: the first-party click-through
// redirect's validation (`followOfferLink`), how public pages present each
// offer's retailer action (`listOfferLinks`), anonymous Outbound Clicks, and
// their 90-day retention rollup (`rollupExpiredClicks`).
// Depends on the catalog and ingestion modules' public interfaces.
export {
  followOfferLink,
  isSpeculativeRequest,
  listOfferLinks,
  listOutboundClicks,
  lookupClickReferences,
  summariseOutboundClicks,
  type ClickReferenceMatch,
  type ClickThrough,
  type FollowOptions,
  type OfferLinkView,
  type OutboundClick,
  type OutboundClickBreakdown,
  type OutboundClickSummary,
} from "./clicks";
export {
  RAW_CLICK_RETENTION_DAYS,
  listDailyClickCounts,
  rollupExpiredClicks,
  type ClickRollupResult,
  type DailyClickCount,
} from "./retention";
export type { UnavailableReason } from "./links";
export type { LinkKind } from "./schema";
