import { sql } from "drizzle-orm";
import { boolean, index, integer, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

/**
 * Operational state of a Feed Source. The source itself (name, adapter,
 * mappings) is defined in configuration; a row is created the first time a
 * configured source is seen, keyed by its configuration key.
 */
export const ingestionSources = pgTable("ingestion_sources", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull().unique(),
  paused: boolean("paused").notNull().default(false),
  pausedAt: timestamp("paused_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const importRunStatuses = ["running", "succeeded", "failed"] as const;
export type ImportRunStatus = (typeof importRunStatuses)[number];

export const importRunStatusEnum = pgEnum("import_run_status", importRunStatuses);

/** One Import Run of a Feed Source. At most one run per source is running at a time. */
export const importRuns = pgTable(
  "import_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => ingestionSources.id, { onDelete: "restrict" }),
    status: importRunStatusEnum("status").notNull().default("running"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    /** Provenance of the fetched feed: when, from where, and a hash of its content. */
    fetchedAt: timestamp("fetched_at", { withTimezone: true }),
    feedLocation: text("feed_location"),
    feedContentHash: text("feed_content_hash"),
    recordCount: integer("record_count").notNull().default(0),
    createdCount: integer("created_count").notNull().default(0),
    updatedCount: integer("updated_count").notNull().default(0),
    unchangedCount: integer("unchanged_count").notNull().default(0),
    rejectedCount: integer("rejected_count").notNull().default(0),
    /** Imported offers stored but held back from publication. */
    heldCount: integer("held_count").notNull().default(0),
    /** Previously imported offers missing from a full feed, now marked out of stock. */
    missingCount: integer("missing_count").notNull().default(0),
    failureReason: text("failure_reason"),
  },
  (table) => [
    index("import_runs_source_started_idx").on(table.sourceId, table.startedAt),
    uniqueIndex("import_runs_one_running_per_source")
      .on(table.sourceId)
      .where(sql`${table.status} = 'running'`),
  ],
);

/** A source record an Import Run rejected, with every reason it was rejected. */
export const importRejections = pgTable(
  "import_rejections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id")
      .notNull()
      .references(() => importRuns.id, { onDelete: "restrict" }),
    /** 1-based position of the record in the feed. */
    position: integer("position").notNull(),
    /** The source record id, when the record had one. */
    recordId: text("record_id"),
    reasons: text("reasons").array().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("import_rejections_run_idx").on(table.runId, table.position)],
);
