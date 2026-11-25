// Import Runs: fetch a Feed Source through its adapter, validate each record,
// and hand valid records to the catalog. Runs only for sources registered and
// enabled in configuration and not paused. A feed that can't be read as a
// whole changes nothing and is recorded as a failed run; individual bad
// records are rejected with reasons while the rest proceed. Re-running is
// always safe: offers are keyed by (source, source record id).
import { createHash } from "node:crypto";
import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { londonDate } from "@/lib/london-time";
import {
  applyImportedOffer,
  listHeldImportedOffers,
  markMissingImportedOffers,
  recordAuditEntry,
  summariseImportedOffers,
  type Actor,
  type HeldImportedOffer,
  type ImportedOffer,
  type ImportedOfferSummary,
} from "@/modules/catalog";
import { FeedError, type FetchedFeed, type SourceAdapter } from "./adapter";
import { adapterFor, loadSourceDefinitions, type SourceDefinition } from "./config";
import { importRejections, importRuns, ingestionSources, type ImportRunStatus } from "./schema";
import { normaliseSourceRecord, type SourceRecord } from "./source-record";

/** A run still "running" after this long is assumed to have died and may be replaced. */
const ABANDONED_AFTER_MS = 60 * 60 * 1000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ImportRunCounts = {
  records: number;
  created: number;
  updated: number;
  unchanged: number;
  rejected: number;
  /** Stored but held back from publication. */
  held: number;
  /** Missing from a full feed and marked out of stock. */
  missing: number;
};

export type ImportRunResult =
  | { status: "succeeded"; runId: string; counts: ImportRunCounts }
  | { status: "failed"; runId: string; counts: ImportRunCounts; failureReason: string }
  | { status: "skipped"; reason: "disabled" | "paused" | "already_running" };

export class UnknownFeedSourceError extends Error {
  constructor(key: string) {
    super(`No Feed Source "${key}" is registered in configuration.`);
    this.name = "UnknownFeedSourceError";
  }
}

async function requireDefinition(key: string): Promise<SourceDefinition> {
  const definition = (await loadSourceDefinitions()).find((source) => source.key === key);
  if (!definition) throw new UnknownFeedSourceError(key);
  return definition;
}

async function ensureSourceState(key: string): Promise<typeof ingestionSources.$inferSelect> {
  const db = getDb();
  await db.insert(ingestionSources).values({ key }).onConflictDoNothing({ target: ingestionSources.key });
  const [state] = await db.select().from(ingestionSources).where(eq(ingestionSources.key, key));
  return state!;
}

function isUniqueViolation(error: unknown): boolean {
  for (let cause = error; cause && typeof cause === "object"; cause = (cause as { cause?: unknown }).cause) {
    if ((cause as { code?: unknown }).code === "23505") return true;
  }
  return false;
}

/** Starts a run, or returns null if another run of the source is in progress. */
async function startRun(sourceId: string): Promise<string | null> {
  const db = getDb();
  const insert = async () => {
    const [run] = await db.insert(importRuns).values({ sourceId }).returning({ id: importRuns.id });
    return run!.id;
  };
  try {
    return await insert();
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }
  const abandoned = await db
    .update(importRuns)
    .set({
      status: "failed",
      finishedAt: new Date(),
      failureReason: "The run stopped without finishing and was replaced by a later run",
    })
    .where(
      and(
        eq(importRuns.sourceId, sourceId),
        eq(importRuns.status, "running"),
        lt(importRuns.startedAt, new Date(Date.now() - ABANDONED_AFTER_MS)),
      ),
    )
    .returning({ id: importRuns.id });
  if (!abandoned.length) return null;
  try {
    return await insert();
  } catch (error) {
    if (isUniqueViolation(error)) return null;
    throw error;
  }
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) =>
    entry && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : entry,
  );
}

function toImportedOffer(
  source: SourceDefinition,
  feed: FetchedFeed,
  runId: string,
  record: SourceRecord,
  retailerSlug: string,
): ImportedOffer {
  const contentHash = createHash("sha256").update(canonicalJson(record)).digest("hex");
  const origin = `network ${feed.network}, advertiser ${record.advertiserId}, feed ${feed.feedId}`;
  const variantAttributes: Record<string, string> = {};
  if (record.colour) variantAttributes.Colour = record.colour;
  if (record.size) variantAttributes.Size = record.size;
  return {
    source: source.key,
    importRunId: runId,
    externalId: record.recordId,
    retailerSlug,
    categorySlug: record.partnerCategory ? (source.categories[record.partnerCategory] ?? null) : null,
    partnerCategory: record.partnerCategory,
    product: { brand: record.brand, name: record.title, gtin: record.gtin, mpn: record.mpn, variantAttributes },
    price: record.currentPrice,
    wasPrice: record.wasPrice,
    comparisonPriceSource: `${source.name} was price (${origin})`,
    stockStatus: record.stockStatus,
    deliveryRegions: record.deliveryRegions,
    deliveryCost: record.deliveryCost,
    retailerUrl: record.landingUrl,
    affiliateUrl: record.trackingUrl,
    promotionText: record.promotionText,
    coupon: record.voucher
      ? {
          code: record.voucher.code,
          reduction: record.voucher.discount,
          minimumSpendMinor: record.voucher.minimumSpend?.amountMinor ?? null,
          eligibility: record.voucher.eligibility,
          stackable: record.voucher.stackable,
          terms: record.voucher.terms,
          expiresOn: record.voucher.expiresAt ? londonDate(record.voucher.expiresAt) : null,
          source: `${source.name} (${origin})`,
        }
      : null,
    cashback: record.cashback
      ? {
          amount: record.cashback.amount,
          eligibility: record.cashback.eligibility,
          redemption: record.cashback.redemption,
          expiresOn: record.cashback.expiresAt ? londonDate(record.cashback.expiresAt) : null,
          source: `${source.name} (${origin})`,
        }
      : null,
    bundleItems: record.bundleItems,
    expiresAt: record.offerExpiresAt,
    sourceDetails: `Imported from ${source.name} (${origin}, product ${record.merchantProductId})`,
    fetchedAt: feed.fetchedAt,
    contentHash,
    sourceRecord: {
      record: JSON.parse(JSON.stringify(record)) as Record<string, unknown>,
      provenance: {
        source: source.key,
        importRunId: runId,
        fetchedAt: feed.fetchedAt.toISOString(),
        feedLocation: feed.location,
        feedContentHash: feed.contentHash,
        recordContentHash: contentHash,
      },
    },
  };
}

async function finishRun(
  runId: string,
  status: Exclude<ImportRunStatus, "running">,
  counts: ImportRunCounts,
  details: { feed?: FetchedFeed; failureReason?: string },
): Promise<void> {
  await getDb()
    .update(importRuns)
    .set({
      status,
      finishedAt: new Date(),
      fetchedAt: details.feed?.fetchedAt,
      feedLocation: details.feed?.location,
      feedContentHash: details.feed?.contentHash,
      recordCount: counts.records,
      createdCount: counts.created,
      updatedCount: counts.updated,
      unchangedCount: counts.unchanged,
      rejectedCount: counts.rejected,
      heldCount: counts.held,
      missingCount: counts.missing,
      failureReason: details.failureReason ?? null,
    })
    .where(eq(importRuns.id, runId));
}

async function importFeed(
  source: SourceDefinition,
  feed: FetchedFeed,
  runId: string,
  counts: ImportRunCounts,
  now: Date,
): Promise<void> {
  const db = getDb();
  const reject = async (position: number, recordId: string | null, reasons: string[]) => {
    counts.rejected++;
    await db.insert(importRejections).values({ runId, position, recordId, reasons });
  };
  const imported = new Set<string>();
  counts.records = feed.entries.length;

  for (const entry of feed.entries) {
    if ("problems" in entry) {
      await reject(entry.position, entry.recordId ?? null, entry.problems);
      continue;
    }
    const result = normaliseSourceRecord(entry.fields, feed);
    if (!result.ok) {
      await reject(entry.position, result.recordId, result.reasons);
      continue;
    }
    const { record } = result;
    if (imported.has(record.recordId)) {
      await reject(entry.position, record.recordId, ["The feed lists this record more than once"]);
      continue;
    }
    const retailerSlug = source.retailers[record.advertiserId];
    if (!retailerSlug) {
      await reject(entry.position, record.recordId, [
        `Advertiser ${record.advertiserId} is not mapped to a retailer for this source`,
      ]);
      continue;
    }
    let outcome;
    try {
      outcome = await applyImportedOffer(toImportedOffer(source, feed, runId, record, retailerSlug), now);
    } catch (error) {
      console.error(`Import of ${source.key} record ${record.recordId} failed`, error);
      await reject(entry.position, record.recordId, ["The record could not be saved; it will be retried next run"]);
      continue;
    }
    if (outcome.status === "rejected") {
      await reject(entry.position, record.recordId, outcome.reasons);
      continue;
    }
    imported.add(record.recordId);
    counts[outcome.status]++;
    if (!outcome.published) counts.held++;
  }

  if (source.mode === "full") {
    counts.missing = await markMissingImportedOffers(source.key, [...imported], feed.fetchedAt);
  }
}

export type RunOptions = {
  /**
   * Test seam (an injected clock): treat the feed as fetched at `now`, which
   * becomes the time of its Price Observations and the "today" of the
   * publication rules. Run bookkeeping keeps the real time. Defaults to now.
   */
  now?: Date;
  /**
   * Seeding seam: fetch through this adapter instead of the source's configured
   * one (key, mappings and mode still come from configuration), e.g. to replay
   * a fixture feed's earlier prices in development (`seedDemoDeals`).
   */
  adapter?: SourceAdapter;
};

/**
 * Runs one Import Run for a configured Feed Source. Skips sources that are
 * disabled in configuration, paused by an operator, or already running.
 * Throws `UnknownFeedSourceError` for a key that isn't configured.
 */
export async function runFeedSource(key: string, options: RunOptions = {}): Promise<ImportRunResult> {
  const source = await requireDefinition(key);
  if (!source.enabled) return { status: "skipped", reason: "disabled" };
  const state = await ensureSourceState(key);
  if (state.paused) return { status: "skipped", reason: "paused" };
  const runId = await startRun(state.id);
  if (!runId) return { status: "skipped", reason: "already_running" };

  const counts: ImportRunCounts = {
    records: 0,
    created: 0,
    updated: 0,
    unchanged: 0,
    rejected: 0,
    held: 0,
    missing: 0,
  };
  let feed: FetchedFeed;
  try {
    feed = await (options.adapter ?? adapterFor(source)).fetch();
    if (options.now) feed = { ...feed, fetchedAt: options.now };
  } catch (error) {
    const failureReason = error instanceof FeedError ? error.message : "The feed could not be fetched";
    if (!(error instanceof FeedError)) console.error(`Fetching ${key} failed`, error);
    await finishRun(runId, "failed", counts, { failureReason });
    return { status: "failed", runId, counts, failureReason };
  }

  try {
    await importFeed(source, feed, runId, counts, options.now ?? new Date());
  } catch (error) {
    console.error(`Import Run ${runId} of ${key} failed`, error);
    const failureReason = "The run stopped unexpectedly; records already imported are kept and the next run retries";
    await finishRun(runId, "failed", counts, { feed, failureReason });
    return { status: "failed", runId, counts, failureReason };
  }
  await finishRun(runId, "succeeded", counts, { feed });
  return { status: "succeeded", runId, counts };
}

/** Runs every enabled Feed Source in configuration order (the scheduled job). */
export async function runEnabledFeedSources(): Promise<{ key: string; result: ImportRunResult }[]> {
  const results: { key: string; result: ImportRunResult }[] = [];
  for (const source of await loadSourceDefinitions()) {
    if (source.enabled) results.push({ key: source.key, result: await runFeedSource(source.key) });
  }
  return results;
}

// ---------------------------------------------------------------------------
// Operating Feed Sources

async function setPaused(key: string, paused: boolean, actor: Actor): Promise<void> {
  await requireDefinition(key);
  const state = await ensureSourceState(key);
  if (state.paused === paused) return;
  await getDb().transaction(async (tx) => {
    await tx
      .update(ingestionSources)
      .set({ paused, pausedAt: paused ? new Date() : null, updatedAt: sql`now()` })
      .where(eq(ingestionSources.id, state.id));
    await recordAuditEntry(tx, {
      actor,
      entityType: "ingestion_source",
      entityId: state.id,
      action: paused ? "paused" : "resumed",
      changes: { paused: { before: state.paused, after: paused } },
    });
  });
}

/** Stops Import Runs for a source until it is resumed. Public pages are unaffected. */
export async function pauseFeedSource(key: string, actor: Actor): Promise<void> {
  await setPaused(key, true, actor);
}

export async function resumeFeedSource(key: string, actor: Actor): Promise<void> {
  await setPaused(key, false, actor);
}

// ---------------------------------------------------------------------------
// Reading sources and runs

export type ImportRunSummary = {
  id: string;
  status: ImportRunStatus;
  startedAt: Date;
  finishedAt: Date | null;
  counts: ImportRunCounts;
  failureReason: string | null;
};

export type FeedSourceOverview = {
  key: string;
  name: string;
  enabled: boolean;
  paused: boolean;
  pausedAt: Date | null;
  mode: SourceDefinition["mode"];
  adapterType: SourceDefinition["adapter"]["type"];
  lastRun: ImportRunSummary | null;
};

export type FeedSourceDetails = FeedSourceOverview & {
  /** Id for the source's audit history; null until the source has been run or paused. */
  auditEntityId: string | null;
  location: string;
  retailerMappings: number;
  categoryMappings: number;
  recentRuns: ImportRunSummary[];
  offers: ImportedOfferSummary;
  heldOffers: HeldImportedOffer[];
};

export type ImportRejectionView = { position: number; recordId: string | null; reasons: string[] };

export type ImportRunDetails = ImportRunSummary & {
  source: { key: string; name: string };
  fetchedAt: Date | null;
  feedLocation: string | null;
  feedContentHash: string | null;
  rejections: ImportRejectionView[];
};

const runColumns = {
  id: importRuns.id,
  sourceId: importRuns.sourceId,
  status: importRuns.status,
  startedAt: importRuns.startedAt,
  finishedAt: importRuns.finishedAt,
  failureReason: importRuns.failureReason,
  records: importRuns.recordCount,
  created: importRuns.createdCount,
  updated: importRuns.updatedCount,
  unchanged: importRuns.unchangedCount,
  rejected: importRuns.rejectedCount,
  held: importRuns.heldCount,
  missing: importRuns.missingCount,
};

type RunRow = Omit<ImportRunSummary, "counts"> & ImportRunCounts & { sourceId: string };

function runSummary(row: RunRow): ImportRunSummary {
  return {
    id: row.id,
    status: row.status,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    failureReason: row.failureReason,
    counts: {
      records: row.records,
      created: row.created,
      updated: row.updated,
      unchanged: row.unchanged,
      rejected: row.rejected,
      held: row.held,
      missing: row.missing,
    },
  };
}

function overview(
  source: SourceDefinition,
  state: typeof ingestionSources.$inferSelect | undefined,
  lastRun: RunRow | undefined,
): FeedSourceOverview {
  return {
    key: source.key,
    name: source.name,
    enabled: source.enabled,
    paused: state?.paused ?? false,
    pausedAt: state?.pausedAt ?? null,
    mode: source.mode,
    adapterType: source.adapter.type,
    lastRun: lastRun ? runSummary(lastRun) : null,
  };
}

/** Every configured Feed Source with its state and latest run. */
export async function listFeedSources(): Promise<FeedSourceOverview[]> {
  const sources = await loadSourceDefinitions();
  if (!sources.length) return [];
  const db = getDb();
  const states = await db
    .select()
    .from(ingestionSources)
    .where(
      inArray(
        ingestionSources.key,
        sources.map((source) => source.key),
      ),
    );
  const stateIds = states.map((state) => state.id);
  const lastRuns: RunRow[] = stateIds.length
    ? await db
        .selectDistinctOn([importRuns.sourceId], runColumns)
        .from(importRuns)
        .where(inArray(importRuns.sourceId, stateIds))
        .orderBy(importRuns.sourceId, desc(importRuns.startedAt))
    : [];
  return sources.map((source) => {
    const state = states.find((candidate) => candidate.key === source.key);
    return overview(source, state, state && lastRuns.find((run) => run.sourceId === state.id));
  });
}

/** A configured Feed Source with its recent runs and imported offers, or null if not configured. */
export async function getFeedSource(key: string): Promise<FeedSourceDetails | null> {
  const source = (await loadSourceDefinitions()).find((candidate) => candidate.key === key);
  if (!source) return null;
  const db = getDb();
  const [state] = await db.select().from(ingestionSources).where(eq(ingestionSources.key, key));
  const recentRuns: RunRow[] = state
    ? await db
        .select(runColumns)
        .from(importRuns)
        .where(eq(importRuns.sourceId, state.id))
        .orderBy(desc(importRuns.startedAt))
        .limit(20)
    : [];
  const [offers, heldOffers] = await Promise.all([summariseImportedOffers(key), listHeldImportedOffers(key)]);
  return {
    ...overview(source, state, recentRuns[0]),
    auditEntityId: state?.id ?? null,
    location: source.adapter.path,
    retailerMappings: Object.keys(source.retailers).length,
    categoryMappings: Object.keys(source.categories).length,
    recentRuns: recentRuns.map(runSummary),
    offers,
    heldOffers,
  };
}

/** One Import Run of a source, with every rejected record. */
export async function getImportRun(key: string, runId: string): Promise<ImportRunDetails | null> {
  if (!UUID_PATTERN.test(runId)) return null;
  const source = (await loadSourceDefinitions()).find((candidate) => candidate.key === key);
  if (!source) return null;
  const db = getDb();
  const [row] = await db
    .select({
      ...runColumns,
      fetchedAt: importRuns.fetchedAt,
      feedLocation: importRuns.feedLocation,
      feedContentHash: importRuns.feedContentHash,
    })
    .from(importRuns)
    .innerJoin(ingestionSources, eq(ingestionSources.id, importRuns.sourceId))
    .where(and(eq(importRuns.id, runId), eq(ingestionSources.key, key)));
  if (!row) return null;
  const rejections = await db
    .select({
      position: importRejections.position,
      recordId: importRejections.recordId,
      reasons: importRejections.reasons,
    })
    .from(importRejections)
    .where(eq(importRejections.runId, runId))
    .orderBy(importRejections.position);
  return {
    ...runSummary(row),
    source: { key: source.key, name: source.name },
    fetchedAt: row.fetchedAt,
    feedLocation: row.feedLocation,
    feedContentHash: row.feedContentHash,
    rejections,
  };
}
