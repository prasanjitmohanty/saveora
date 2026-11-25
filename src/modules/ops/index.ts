// Public interface of the ops module: first-party health check and separate
// external Feed Source alert evaluation.
export {
  CRITICAL_FEED_ALERT_WINDOW_MINUTES,
  FEED_STALE_HOURS,
  evaluateFeedAlerts,
  type FeedAlert,
  type FeedHealthEvaluation,
  type FeedSourceHealthInput,
} from "./alerts";
export { checkFeedAlerts, checkSystemHealth, type SystemHealth } from "./health";
