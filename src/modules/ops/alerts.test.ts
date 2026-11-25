import { describe, expect, it } from "vitest";
import {
  CRITICAL_FEED_ALERT_WINDOW_MINUTES,
  FEED_STALE_HOURS,
  evaluateFeedAlerts,
  type FeedSourceHealthInput,
} from "./alerts";

const now = new Date("2026-11-25T15:00:00Z");
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000);

const healthy = (overrides: Partial<FeedSourceHealthInput> = {}): FeedSourceHealthInput => ({
  key: "pilot-fixture-feed",
  name: "Pilot fixture feed",
  enabled: true,
  paused: false,
  latestRun: {
    status: "succeeded",
    startedAt: minutesAgo(30),
    finishedAt: minutesAgo(29),
    failureReason: null,
  },
  lastSucceededAt: minutesAgo(29),
  ...overrides,
});

describe("evaluateFeedAlerts", () => {
  it("reports healthy when enabled unpaused sources succeeded recently", () => {
    expect(CRITICAL_FEED_ALERT_WINDOW_MINUTES).toBe(15);
    expect(FEED_STALE_HOURS).toBe(24);
    expect(evaluateFeedAlerts([healthy()], now)).toEqual({
      status: "ok",
      alerts: [],
      enabledCount: 1,
      pausedCount: 0,
    });
  });

  it("ignores disabled and intentionally paused sources", () => {
    const result = evaluateFeedAlerts(
      [
        healthy({ key: "disabled-src", enabled: false, latestRun: { status: "failed", startedAt: minutesAgo(5), finishedAt: minutesAgo(5), failureReason: "HTTP 500" }, lastSucceededAt: null }),
        healthy({ key: "paused-src", paused: true, latestRun: { status: "failed", startedAt: minutesAgo(5), finishedAt: minutesAgo(5), failureReason: "Paused" }, lastSucceededAt: null }),
      ],
      now,
    );
    expect(result).toEqual({ status: "ok", alerts: [], enabledCount: 1, pausedCount: 1 });
  });

  it("raises a critical alert when an enabled unpaused source's latest run failed", () => {
    const result = evaluateFeedAlerts(
      [
        healthy({
          latestRun: { status: "failed", startedAt: minutesAgo(5), finishedAt: minutesAgo(5), failureReason: "Timeout" },
        }),
      ],
      now,
    );
    expect(result.status).toBe("degraded");
    expect(result.alerts).toEqual([
      expect.objectContaining({
        sourceKey: "pilot-fixture-feed",
        severity: "critical",
        kind: "feed_failure",
      }),
    ]);
  });

  it("raises a critical alert when an enabled unpaused source has not succeeded within 24 hours", () => {
    const result = evaluateFeedAlerts([healthy({ lastSucceededAt: hoursAgo(25) })], now);
    expect(result.status).toBe("degraded");
    expect(result.alerts).toEqual([
      expect.objectContaining({
        sourceKey: "pilot-fixture-feed",
        severity: "critical",
        kind: "feed_stale",
      }),
    ]);
  });

  it("raises a critical alert when an Import Run is stuck running for over an hour", () => {
    const result = evaluateFeedAlerts(
      [
        healthy({
          latestRun: { status: "running", startedAt: hoursAgo(2), finishedAt: null, failureReason: null },
          lastSucceededAt: null,
        }),
      ],
      now,
    );
    expect(result.status).toBe("degraded");
    expect(result.alerts).toEqual([
      expect.objectContaining({
        sourceKey: "pilot-fixture-feed",
        severity: "critical",
        kind: "feed_stale",
      }),
    ]);
  });
});
