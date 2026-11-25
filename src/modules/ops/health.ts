// First-party health and separate external Feed Source monitoring.
import { performance } from "node:perf_hooks";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { listFeedSources } from "@/modules/ingestion";
import { evaluateFeedAlerts, type FeedHealthEvaluation, type FeedSourceHealthInput } from "./alerts";

export type SystemHealth = {
  /** Overall first-party readiness (`ok` -> HTTP 200, `unavailable` -> HTTP 503). */
  status: "ok" | "unavailable";
  firstParty: {
    database: "ok" | "unavailable";
    latencyMs: number;
  };
  /** External feed/network health, measured separately so third-party issues never flip first-party health to 503. */
  external: {
    feeds: FeedHealthEvaluation | { status: "unknown"; alerts: []; enabledCount: 0; pausedCount: 0 };
  };
  checkedAt: string;
};

async function loadFeedHealthInputs(): Promise<FeedSourceHealthInput[]> {
  const sources = await listFeedSources();
  return sources.map((source) => ({
    key: source.key,
    name: source.name,
    enabled: source.enabled,
    paused: source.paused,
    latestRun: source.lastRun
      ? {
          status: source.lastRun.status,
          startedAt: source.lastRun.startedAt,
          finishedAt: source.lastRun.finishedAt,
          failureReason: source.lastRun.failureReason,
        }
      : null,
    lastSucceededAt:
      source.lastRun?.status === "succeeded" ? (source.lastRun.finishedAt ?? source.lastRun.startedAt) : null,
  }));
}

/** Evaluates external Feed Source health for scheduled alerting (<= 15-minute failure SLA). */
export async function checkFeedAlerts(options: { now?: Date } = {}): Promise<FeedHealthEvaluation> {
  const now = options.now ?? new Date();
  const sources = await loadFeedHealthInputs();
  return evaluateFeedAlerts(sources, now);
}

/**
 * Checks first-party database readiness and (separately) external Feed Source
 * status. External feed errors are isolated and never cause a 503.
 */
export async function checkSystemHealth(options: { now?: Date } = {}): Promise<SystemHealth> {
  const now = options.now ?? new Date();
  const start = performance.now();
  let database: "ok" | "unavailable" = "ok";
  try {
    await getDb().execute(sql`select 1`);
  } catch {
    database = "unavailable";
  }
  const latencyMs = Math.round((performance.now() - start) * 10) / 10;

  let feeds: SystemHealth["external"]["feeds"] = {
    status: "unknown",
    alerts: [],
    enabledCount: 0,
    pausedCount: 0,
  };
  if (database === "ok") {
    try {
      feeds = await checkFeedAlerts({ now });
    } catch {
      // External feed config/status failure fails safely without taking down first-party health.
    }
  }

  return {
    status: database === "ok" ? "ok" : "unavailable",
    firstParty: { database, latencyMs },
    external: { feeds },
    checkedAt: now.toISOString(),
  };
}
