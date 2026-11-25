// Commission report ingestion and owner-facing business & quality reporting.
// Depends only on the public interfaces of catalog, clicks, and ingestion.
import { createHash } from "node:crypto";
import { and, desc, eq, gte, inArray, lte, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db/client";
import { isCalendarDate, londonLocalToInstant } from "@/lib/london-time";
import {
  listRetailersWithIds,
  summariseCatalogFreshness,
  summariseReportQuality,
  type Actor,
  type CatalogFreshnessSummary,
  type ReportQualitySummary,
} from "@/modules/catalog";
import { lookupClickReferences, summariseOutboundClicks, type OutboundClickSummary } from "@/modules/clicks";
import { getAffiliateProgram, listAffiliatePrograms } from "@/modules/ingestion";
import {
  parseCommissionReport,
  summariseCommissionEarnings,
  transitionCommission,
  type CommissionEarningsSummary,
  type RejectedCommissionRow,
} from "./commissions";
import { affiliateCommissions, commissionImportRuns, type CommissionStatus } from "./schema";

export type ImportCommissionReportInput = {
  sourceKey: string;
  reportJson: string;
  actor: Actor;
  now?: Date;
};

export type ImportCommissionReportResult =
  | {
      ok: true;
      runId: string;
      feedSourceKey: string;
      periodStart: string;
      periodEnd: string;
      counts: { records: number; created: number; updated: number; unchanged: number; rejected: number };
      rejected: RejectedCommissionRow[];
    }
  | { ok: false; error: string };

/**
 * Imports an affiliate-network commission report for a registered Feed Source.
 * Maps advertisers to approved retailers, anonymously resolves click references
 * when available, transitions pending -> approved -> reversed idempotently, and
 * rejects unmapped advertisers or malformed/identity-bearing rows.
 */
export async function importCommissionReport(
  input: ImportCommissionReportInput,
): Promise<ImportCommissionReportResult> {
  const now = input.now ?? new Date();
  const sourceKey = input.sourceKey.trim();
  const program = await getAffiliateProgram(sourceKey);
  if (!program) return { ok: false, error: `Unknown Feed Source "${sourceKey}".` };

  let parsed;
  try {
    parsed = parseCommissionReport(input.reportJson);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not parse commission report." };
  }

  const retailers = await listRetailersWithIds();
  const retailerBySlug = new Map(retailers.map((retailer) => [retailer.slug, retailer]));
  const rejected: RejectedCommissionRow[] = [...parsed.rejected];

  const valid = parsed.transactions.flatMap((tx, index) => {
    const slug = program.advertiserRetailers[tx.advertiserId];
    const retailer = slug ? retailerBySlug.get(slug) : undefined;
    if (!retailer) {
      rejected.push({
        position: index + 1,
        transactionId: tx.networkTransactionId,
        reasons: [`Advertiser "${tx.advertiserId}" is not mapped to an approved retailer for "${sourceKey}"`],
      });
      return [];
    }
    return [{ tx, retailerId: retailer.id }];
  });

  const clickMatches = await lookupClickReferences(
    valid.map((item) => item.tx.clickReference).filter((ref): ref is string => ref !== null),
  );
  const reportHash = createHash("sha256").update(input.reportJson).digest("hex");

  return getDb().transaction(async (tx) => {
    const [run] = await tx
      .insert(commissionImportRuns)
      .values({
        feedSourceKey: program.sourceKey,
        periodStart: parsed.periodStart,
        periodEnd: parsed.periodEnd,
        reportHash,
        importedAt: now,
        importedById: input.actor.id,
        importedByName: input.actor.name,
        recordCount: parsed.transactions.length + parsed.rejected.length,
        rejectedCount: rejected.length,
      })
      .returning({ id: commissionImportRuns.id });
    const runId = run!.id;

    const txIds = valid.map((item) => item.tx.networkTransactionId);
    const existingRows = txIds.length
      ? await tx
          .select({
            id: affiliateCommissions.id,
            networkTransactionId: affiliateCommissions.networkTransactionId,
            status: affiliateCommissions.status,
            commissionMinor: affiliateCommissions.commissionMinor,
            approvedMinor: affiliateCommissions.approvedMinor,
            reversedMinor: affiliateCommissions.reversedMinor,
            offerId: affiliateCommissions.offerId,
          })
          .from(affiliateCommissions)
          .where(
            and(
              eq(affiliateCommissions.feedSourceKey, program.sourceKey),
              inArray(affiliateCommissions.networkTransactionId, txIds),
            ),
          )
      : [];
    const existingByTxId = new Map(existingRows.map((row) => [row.networkTransactionId, row]));

    let created = 0;
    let updated = 0;
    let unchanged = 0;

    for (const { tx: incoming, retailerId } of valid) {
      const existing = existingByTxId.get(incoming.networkTransactionId) ?? null;
      const clickMatch = incoming.clickReference ? clickMatches.get(incoming.clickReference) : undefined;
      const matchedOfferId =
        clickMatch && clickMatch.retailerId === retailerId && clickMatch.feedSourceKey === program.sourceKey
          ? clickMatch.offerId
          : null;
      const next = transitionCommission(existing, incoming);

      if (!existing) {
        await tx.insert(affiliateCommissions).values({
          feedSourceKey: program.sourceKey,
          networkTransactionId: incoming.networkTransactionId,
          retailerId,
          offerId: matchedOfferId,
          clickReference: incoming.clickReference,
          status: next.status,
          commissionMinor: next.commissionMinor,
          approvedMinor: next.approvedMinor,
          reversedMinor: next.reversedMinor,
          currency: incoming.currency,
          occurredAt: incoming.occurredAt,
          periodStart: parsed.periodStart,
          periodEnd: parsed.periodEnd,
          statusUpdatedAt: now,
          lastImportRunId: runId,
        });
        created += 1;
      } else if (next.changed) {
        await tx
          .update(affiliateCommissions)
          .set({
            status: next.status,
            commissionMinor: next.commissionMinor,
            approvedMinor: next.approvedMinor,
            reversedMinor: next.reversedMinor,
            offerId: existing.offerId ?? matchedOfferId,
            periodStart: parsed.periodStart,
            periodEnd: parsed.periodEnd,
            statusUpdatedAt: now,
            lastImportRunId: runId,
            updatedAt: sql`now()`,
          })
          .where(eq(affiliateCommissions.id, existing.id));
        updated += 1;
      } else {
        unchanged += 1;
      }
    }

    await tx
      .update(commissionImportRuns)
      .set({ createdCount: created, updatedCount: updated, unchangedCount: unchanged })
      .where(eq(commissionImportRuns.id, runId));

    return {
      ok: true,
      runId,
      feedSourceKey: program.sourceKey,
      periodStart: parsed.periodStart,
      periodEnd: parsed.periodEnd,
      counts: {
        records: parsed.transactions.length + parsed.rejected.length,
        created,
        updated,
        unchanged,
        rejected: rejected.length,
      },
      rejected,
    };
  });
}

export type RetailerProgramMetrics = {
  retailerId: string;
  retailerName: string;
  feedSourceKey: string | null;
  programName: string;
  affiliateClicks: number;
  directClicks: number;
  earnings: CommissionEarningsSummary;
};

export type CommissionImportRunView = {
  id: string;
  feedSourceKey: string;
  periodStart: string;
  periodEnd: string;
  importedAt: Date;
  importedByName: string;
  recordCount: number;
  createdCount: number;
  updatedCount: number;
  unchangedCount: number;
  rejectedCount: number;
};

export type OwnerReport = {
  periodStart: string | null;
  periodEnd: string | null;
  clicks: OutboundClickSummary;
  earnings: CommissionEarningsSummary;
  byRetailerAndProgram: RetailerProgramMetrics[];
  freshness: CatalogFreshnessSummary;
  reports: ReportQualitySummary;
  recentImports: CommissionImportRunView[];
};

/**
 * Owner-facing reporting across qualified outbound clicks, pending/approved/
 * reversed Affiliate Commissions and Confirmed Affiliate Earnings, catalog
 * freshness/validity, and shopper invalid-report rates. Never predicts a
 * commission per click or feeds commission data into public ranking.
 */
export async function getOwnerReport(
  options: { periodStart?: string; periodEnd?: string; now?: Date } = {},
): Promise<OwnerReport> {
  const now = options.now ?? new Date();
  const periodStart = options.periodStart && isCalendarDate(options.periodStart) ? options.periodStart : undefined;
  const periodEnd =
    options.periodEnd && isCalendarDate(options.periodEnd) && (!periodStart || options.periodEnd >= periodStart)
      ? options.periodEnd
      : undefined;

  const commissionConditions: SQL[] = [];
  let reportSince: Date | undefined;
  if (periodStart) {
    const startInstant = londonLocalToInstant(`${periodStart}T00:00`);
    if (startInstant) {
      commissionConditions.push(gte(affiliateCommissions.occurredAt, startInstant));
      reportSince = startInstant;
    }
  }
  if (periodEnd) {
    const [y, m, d] = periodEnd.split("-").map(Number);
    const nextDay = new Date(Date.UTC(y!, m! - 1, d! + 1)).toISOString().slice(0, 10);
    const endExclusive = londonLocalToInstant(`${nextDay}T00:00`);
    if (endExclusive) commissionConditions.push(sql`${affiliateCommissions.occurredAt} < ${endExclusive}`);
  }

  const db = getDb();
  const [clicks, commissionRows, freshness, reports, retailers, programs, recentImports] = await Promise.all([
    summariseOutboundClicks({ periodStart, periodEnd }),
    db
      .select({
        retailerId: affiliateCommissions.retailerId,
        feedSourceKey: affiliateCommissions.feedSourceKey,
        status: affiliateCommissions.status,
        commissionMinor: affiliateCommissions.commissionMinor,
        approvedMinor: affiliateCommissions.approvedMinor,
        reversedMinor: affiliateCommissions.reversedMinor,
      })
      .from(affiliateCommissions)
      .where(commissionConditions.length ? and(...commissionConditions) : undefined),
    summariseCatalogFreshness({ now }),
    summariseReportQuality({ since: reportSince, now }),
    listRetailersWithIds(),
    listAffiliatePrograms(),
    db
      .select({
        id: commissionImportRuns.id,
        feedSourceKey: commissionImportRuns.feedSourceKey,
        periodStart: commissionImportRuns.periodStart,
        periodEnd: commissionImportRuns.periodEnd,
        importedAt: commissionImportRuns.importedAt,
        importedByName: commissionImportRuns.importedByName,
        recordCount: commissionImportRuns.recordCount,
        createdCount: commissionImportRuns.createdCount,
        updatedCount: commissionImportRuns.updatedCount,
        unchangedCount: commissionImportRuns.unchangedCount,
        rejectedCount: commissionImportRuns.rejectedCount,
      })
      .from(commissionImportRuns)
      .orderBy(desc(commissionImportRuns.importedAt))
      .limit(20),
  ]);

  const retailerNames = new Map(retailers.map((retailer) => [retailer.id, retailer.name]));
  const programNames = new Map(programs.map((program) => [program.sourceKey, program.sourceName]));

  const keys = new Set<string>();
  const clicksByKey = new Map<string, { retailerId: string; feedSourceKey: string | null; affiliateClicks: number; directClicks: number }>();
  for (const row of clicks.byRetailerAndSource) {
    const key = `${row.retailerId}::${row.feedSourceKey ?? ""}`;
    keys.add(key);
    clicksByKey.set(key, {
      retailerId: row.retailerId,
      feedSourceKey: row.feedSourceKey,
      affiliateClicks: row.affiliateClicks,
      directClicks: row.directClicks,
    });
  }
  const commissionsByKey = new Map<
    string,
    { retailerId: string; feedSourceKey: string; rows: { status: CommissionStatus; commissionMinor: number; approvedMinor: number; reversedMinor: number }[] }
  >();
  for (const row of commissionRows) {
    const key = `${row.retailerId}::${row.feedSourceKey}`;
    keys.add(key);
    const entry = commissionsByKey.get(key) ?? {
      retailerId: row.retailerId,
      feedSourceKey: row.feedSourceKey,
      rows: [],
    };
    entry.rows.push(row);
    commissionsByKey.set(key, entry);
  }

  const byRetailerAndProgram: RetailerProgramMetrics[] = [...keys]
    .map((key) => {
      const clickRow = clicksByKey.get(key);
      const commRow = commissionsByKey.get(key);
      const retailerId = clickRow?.retailerId ?? commRow!.retailerId;
      const feedSourceKey = clickRow ? clickRow.feedSourceKey : commRow!.feedSourceKey;
      return {
        retailerId,
        retailerName: retailerNames.get(retailerId) ?? "Unknown retailer",
        feedSourceKey,
        programName: feedSourceKey ? (programNames.get(feedSourceKey) ?? feedSourceKey) : "Direct retailer links",
        affiliateClicks: clickRow?.affiliateClicks ?? 0,
        directClicks: clickRow?.directClicks ?? 0,
        earnings: summariseCommissionEarnings(commRow?.rows ?? []),
      };
    })
    .sort(
      (a, b) =>
        b.earnings.confirmedEarningsMinor - a.earnings.confirmedEarningsMinor ||
        b.affiliateClicks + b.directClicks - (a.affiliateClicks + a.directClicks) ||
        a.retailerName.localeCompare(b.retailerName, "en-GB"),
    );

  return {
    periodStart: periodStart ?? null,
    periodEnd: periodEnd ?? null,
    clicks,
    earnings: summariseCommissionEarnings(commissionRows),
    byRetailerAndProgram,
    freshness,
    reports,
    recentImports,
  };
}

/** Lists persisted Affiliate Commissions for a Feed Source (primarily for verification and audits). */
export async function listCommissionsBySource(
  sourceKey: string,
  options: { periodStart?: string; periodEnd?: string } = {},
) {
  const conditions: SQL[] = [eq(affiliateCommissions.feedSourceKey, sourceKey)];
  if (options.periodStart) conditions.push(gte(affiliateCommissions.periodEnd, options.periodStart));
  if (options.periodEnd) conditions.push(lte(affiliateCommissions.periodStart, options.periodEnd));
  return getDb()
    .select({
      networkTransactionId: affiliateCommissions.networkTransactionId,
      retailerId: affiliateCommissions.retailerId,
      offerId: affiliateCommissions.offerId,
      status: affiliateCommissions.status,
      commissionMinor: affiliateCommissions.commissionMinor,
      approvedMinor: affiliateCommissions.approvedMinor,
      reversedMinor: affiliateCommissions.reversedMinor,
      occurredAt: affiliateCommissions.occurredAt,
      periodStart: affiliateCommissions.periodStart,
      periodEnd: affiliateCommissions.periodEnd,
    })
    .from(affiliateCommissions)
    .where(and(...conditions))
    .orderBy(desc(affiliateCommissions.occurredAt));
}
