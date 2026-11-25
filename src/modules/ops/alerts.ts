// Pure operational alert rules for Feed Source monitoring.
// External feed/network health is evaluated separately from first-party web
// and redirect availability so third-party failures never mask or break
// first-party health checks.

/** Target maximum alert latency for critical feed failures (minutes). */
export const CRITICAL_FEED_ALERT_WINDOW_MINUTES = 15;

/** Maximum time (hours) an enabled, unpaused Feed Source may go without a succeeded Import Run before alerting. */
export const FEED_STALE_HOURS = 24;

export type FeedSourceHealthInput = {
  key: string;
  name: string;
  enabled: boolean;
  paused: boolean;
  latestRun: {
    status: "running" | "succeeded" | "failed";
    startedAt: Date;
    finishedAt: Date | null;
    failureReason: string | null;
  } | null;
  lastSucceededAt: Date | null;
};

export type FeedAlert = {
  sourceKey: string;
  sourceName: string;
  severity: "critical";
  kind: "feed_failure" | "feed_stale";
  message: string;
};

export type FeedHealthEvaluation = {
  status: "ok" | "degraded";
  alerts: FeedAlert[];
  enabledCount: number;
  pausedCount: number;
};

/** Evaluates registered Feed Sources for critical failures or staleness at `now`. */
export function evaluateFeedAlerts(sources: readonly FeedSourceHealthInput[], now: Date): FeedHealthEvaluation {
  const alerts: FeedAlert[] = [];
  let enabledCount = 0;
  let pausedCount = 0;
  const staleCutoffMs = now.getTime() - FEED_STALE_HOURS * 3_600_000;

  for (const source of sources) {
    if (!source.enabled) continue;
    enabledCount += 1;
    if (source.paused) {
      pausedCount += 1;
      continue;
    }

    if (source.latestRun?.status === "failed") {
      alerts.push({
        sourceKey: source.key,
        sourceName: source.name,
        severity: "critical",
        kind: "feed_failure",
        message: `Latest Import Run failed${source.latestRun.failureReason ? `: ${source.latestRun.failureReason}` : ""}`,
      });
      continue;
    }

    if (source.latestRun?.status === "running" && source.latestRun.startedAt.getTime() < now.getTime() - 3_600_000) {
      alerts.push({
        sourceKey: source.key,
        sourceName: source.name,
        severity: "critical",
        kind: "feed_stale",
        message: `Import Run has been running without finishing since ${source.latestRun.startedAt.toISOString()}`,
      });
      continue;
    }

    if (source.lastSucceededAt && source.lastSucceededAt.getTime() < staleCutoffMs) {
      alerts.push({
        sourceKey: source.key,
        sourceName: source.name,
        severity: "critical",
        kind: "feed_stale",
        message: `No succeeded Import Run in the last ${FEED_STALE_HOURS} hours (last succeeded ${source.lastSucceededAt.toISOString()})`,
      });
    }
  }

  return {
    status: alerts.length > 0 ? "degraded" : "ok",
    alerts,
    enabledCount,
    pausedCount,
  };
}
