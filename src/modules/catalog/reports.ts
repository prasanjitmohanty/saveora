// Shopper reports, authoritative source suppression, and editorial report
// resolution. Shopper reports never collect accounts, cookies, IP addresses,
// or user identifiers.
import { and, asc, count, desc, eq, gte, inArray, lt, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db/client";
import { londonDate } from "@/lib/london-time";
import type { Money } from "@/lib/money";
import { recordAuditEntry, type Actor, type FieldErrors } from "./editorial";
import { assessReportImpact, reportDueBy, reportRiskFor } from "./freshness";
import { recordPriceObservation } from "./observations";
import {
  auditEntries,
  offerReports,
  products,
  reportReasons,
  reportResolutions,
  retailerOffers,
  retailers,
  type ReportReason,
  type ReportResolution,
  type ReportRisk,
  type ReportStatus,
} from "./schema";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_DETAILS_LENGTH = 500;
const MAX_RESOLUTION_NOTE_LENGTH = 500;
const REPORT_SUPPRESSION_PREFIX = "Corroborated shopper reports";

export type OfferReportTarget = {
  offerId: string;
  productSlug: string;
  productName: string;
  retailerName: string;
  price: Money;
  isLive: boolean;
};

/** Context for the public `/report` form, or null when the offer id is unknown or a draft. */
export async function getOfferForReport(
  offerId: string,
  options: { now?: Date } = {},
): Promise<OfferReportTarget | null> {
  if (!UUID_PATTERN.test(offerId)) return null;
  const today = londonDate(options.now ?? new Date());
  const [row] = await getDb()
    .select({
      offerId: retailerOffers.id,
      productSlug: products.slug,
      brand: products.brand,
      name: products.name,
      retailerName: retailers.name,
      priceMinor: retailerOffers.priceMinor,
      currency: retailerOffers.currency,
      publicationState: retailerOffers.publicationState,
      expiresOn: retailerOffers.expiresOn,
      suppressedAt: retailerOffers.suppressedAt,
    })
    .from(retailerOffers)
    .innerJoin(products, eq(products.id, retailerOffers.productId))
    .innerJoin(retailers, eq(retailers.id, retailerOffers.retailerId))
    .where(eq(retailerOffers.id, offerId.toLowerCase()));
  if (!row || row.publicationState === "draft") return null;
  const isLive =
    row.publicationState === "published" &&
    row.suppressedAt === null &&
    (row.expiresOn === null || row.expiresOn >= today);
  return {
    offerId: row.offerId,
    productSlug: row.productSlug,
    productName: `${row.brand} ${row.name}`,
    retailerName: row.retailerName,
    price: { amountMinor: row.priceMinor, currency: row.currency as Money["currency"] },
    isLive,
  };
}

export type SubmitReportDraft = {
  offerId: string;
  reason: string;
  details: string;
};

export type SubmitReportResult =
  | {
      ok: true;
      reportId: string;
      risk: ReportRisk;
      dueBy: Date;
      offerSuppressed: boolean;
      claimsPaused: boolean;
    }
  | { ok: false; errors: FieldErrors };

function isReportReason(value: string): value is ReportReason {
  return (reportReasons as readonly string[]).includes(value);
}

function isReportResolution(value: string): value is ReportResolution {
  return (reportResolutions as readonly string[]).includes(value);
}

/**
 * Records an anonymous shopper report for an offer. A single open report pauses
 * unsupported savings claims while checking; corroborated reports suppress the
 * offer pending editorial review.
 */
export async function submitOfferReport(
  draft: SubmitReportDraft,
  options: { now?: Date } = {},
): Promise<SubmitReportResult> {
  const now = options.now ?? new Date();
  const errors: FieldErrors = {};
  const offerId = draft.offerId.trim();
  const reason = draft.reason.trim();
  const details = draft.details.trim();

  if (!UUID_PATTERN.test(offerId)) errors.offerId = "Select a valid offer to report.";
  if (!isReportReason(reason)) {
    errors.reason = "Choose what is wrong with this offer (wrong price, dead link, expired offer, or misleading terms).";
  }
  if (details.length > MAX_DETAILS_LENGTH) {
    errors.details = `Keep extra details to ${MAX_DETAILS_LENGTH} characters or fewer.`;
  }
  if (Object.keys(errors).length) return { ok: false, errors };

  return getDb().transaction(async (tx) => {
    const [offer] = await tx
      .select({
        id: retailerOffers.id,
        retailerId: retailerOffers.retailerId,
        publicationState: retailerOffers.publicationState,
        suppressedAt: retailerOffers.suppressedAt,
      })
      .from(retailerOffers)
      .where(eq(retailerOffers.id, offerId.toLowerCase()));
    if (!offer || offer.publicationState === "draft") {
      return { ok: false, errors: { offerId: "We couldn’t find that offer." } };
    }

    const [existing] = await tx
      .select({ total: count() })
      .from(offerReports)
      .where(and(eq(offerReports.offerId, offer.id), eq(offerReports.status, "open")));
    const openAfter = (existing?.total ?? 0) + 1;
    const typedReason = reason as ReportReason;
    const risk = reportRiskFor(typedReason, openAfter);
    const dueBy = reportDueBy(risk, now);

    const [created] = await tx
      .insert(offerReports)
      .values({
        offerId: offer.id,
        retailerId: offer.retailerId,
        reason: typedReason,
        details: details || null,
        risk,
        status: "open",
        dueBy,
        createdAt: now,
      })
      .returning({ id: offerReports.id });

    const impact = assessReportImpact(openAfter);
    if (impact.suppressOffer) {
      // Promote any earlier standard open reports on this offer to high risk now that it is corroborated.
      await tx
        .update(offerReports)
        .set({ risk: "high" })
        .where(and(eq(offerReports.offerId, offer.id), eq(offerReports.status, "open"), eq(offerReports.risk, "standard")));
      if (!offer.suppressedAt) {
        await tx
          .update(retailerOffers)
          .set({
            suppressedAt: now,
            suppressionReason: `${REPORT_SUPPRESSION_PREFIX} (${openAfter} open reports) pending editorial review`,
            updatedAt: sql`now()`,
          })
          .where(eq(retailerOffers.id, offer.id));
      }
    }

    return {
      ok: true,
      reportId: created!.id,
      risk,
      dueBy,
      offerSuppressed: impact.suppressOffer || offer.suppressedAt !== null,
      claimsPaused: impact.suppressSavingsClaims,
    };
  });
}

/**
 * Immediately suppresses an invalid offer based on authoritative source
 * evidence (e.g. feed/merchant notice), removing it from public pages, active
 * discovery and click-through redirects.
 */
export async function suppressOfferFromSourceEvidence(
  offerId: string,
  reason: string,
  actor: Actor,
  options: { now?: Date } = {},
): Promise<{ ok: true } | { ok: false; error: string }> {
  const now = options.now ?? new Date();
  if (!UUID_PATTERN.test(offerId)) return { ok: false, error: "Invalid offer id." };
  const trimmed = reason.trim();
  if (!trimmed) return { ok: false, error: "Provide the authoritative source reason for suppression." };

  return getDb().transaction(async (tx) => {
    const [existing] = await tx
      .select({
        id: retailerOffers.id,
        suppressedAt: retailerOffers.suppressedAt,
        suppressionReason: retailerOffers.suppressionReason,
      })
      .from(retailerOffers)
      .where(eq(retailerOffers.id, offerId.toLowerCase()));
    if (!existing) return { ok: false, error: "Offer not found." };

    await tx
      .update(retailerOffers)
      .set({ suppressedAt: now, suppressionReason: trimmed, updatedAt: sql`now()` })
      .where(eq(retailerOffers.id, existing.id));

    await recordAuditEntry(tx, {
      actor,
      entityType: "retailer_offer",
      entityId: existing.id,
      action: "suppressed_by_source",
      changes: {
        suppressedAt: { before: existing.suppressedAt, after: now },
        suppressionReason: { before: existing.suppressionReason, after: trimmed },
      },
    });
    return { ok: true };
  });
}

export type ConsoleOfferReport = {
  id: string;
  offerId: string;
  productId: string;
  productSlug: string;
  productName: string;
  retailerName: string;
  price: Money;
  offerSuppressed: boolean;
  offerPublicationState: string;
  reason: ReportReason;
  details: string | null;
  risk: ReportRisk;
  status: ReportStatus;
  resolution: ReportResolution | null;
  resolutionNote: string | null;
  dueBy: Date;
  overdue: boolean;
  createdAt: Date;
  resolvedAt: Date | null;
  resolvedByName: string | null;
};

/** Open and recently resolved shopper reports for the editor queue. */
export async function listOfferReportsForConsole(
  options: { now?: Date } = {},
): Promise<{ open: ConsoleOfferReport[]; resolved: ConsoleOfferReport[] }> {
  const now = options.now ?? new Date();
  const rows = await getDb()
    .select({
      id: offerReports.id,
      offerId: offerReports.offerId,
      productId: products.id,
      productSlug: products.slug,
      brand: products.brand,
      name: products.name,
      retailerName: retailers.name,
      priceMinor: retailerOffers.priceMinor,
      currency: retailerOffers.currency,
      suppressedAt: retailerOffers.suppressedAt,
      publicationState: retailerOffers.publicationState,
      reason: offerReports.reason,
      details: offerReports.details,
      risk: offerReports.risk,
      status: offerReports.status,
      resolution: offerReports.resolution,
      resolutionNote: offerReports.resolutionNote,
      dueBy: offerReports.dueBy,
      createdAt: offerReports.createdAt,
      resolvedAt: offerReports.resolvedAt,
      resolvedByName: offerReports.resolvedByName,
    })
    .from(offerReports)
    .innerJoin(retailerOffers, eq(retailerOffers.id, offerReports.offerId))
    .innerJoin(products, eq(products.id, retailerOffers.productId))
    .innerJoin(retailers, eq(retailers.id, offerReports.retailerId))
    .orderBy(
      asc(offerReports.status),
      asc(offerReports.risk),
      asc(offerReports.dueBy),
      desc(offerReports.resolvedAt),
      desc(offerReports.createdAt),
    )
    .limit(200);

  const mapped: ConsoleOfferReport[] = rows.map((row) => ({
    id: row.id,
    offerId: row.offerId,
    productId: row.productId,
    productSlug: row.productSlug,
    productName: `${row.brand} ${row.name}`,
    retailerName: row.retailerName,
    price: { amountMinor: row.priceMinor, currency: row.currency as Money["currency"] },
    offerSuppressed: row.suppressedAt !== null,
    offerPublicationState: row.publicationState,
    reason: row.reason,
    details: row.details,
    risk: row.risk,
    status: row.status,
    resolution: row.resolution,
    resolutionNote: row.resolutionNote,
    dueBy: row.dueBy,
    overdue: row.status === "open" && row.dueBy < now,
    createdAt: row.createdAt,
    resolvedAt: row.resolvedAt,
    resolvedByName: row.resolvedByName,
  }));

  return {
    open: mapped.filter((report) => report.status === "open"),
    resolved: mapped.filter((report) => report.status === "resolved").slice(0, 50),
  };
}

/** Count of open shopper reports awaiting editorial review. */
export async function countOpenOfferReports(): Promise<number> {
  const [row] = await getDb()
    .select({ total: count() })
    .from(offerReports)
    .where(eq(offerReports.status, "open"));
  return row?.total ?? 0;
}

/** Map of offerId -> open report count for the given offers. */
export async function listOpenReportCounts(offerIds: readonly string[]): Promise<Map<string, number>> {
  if (!offerIds.length) return new Map();
  const rows = await getDb()
    .select({ offerId: offerReports.offerId, total: count() })
    .from(offerReports)
    .where(and(inArray(offerReports.offerId, [...offerIds]), eq(offerReports.status, "open")))
    .groupBy(offerReports.offerId);
  return new Map(rows.map((row) => [row.offerId, row.total]));
}

export type ResolveReportInput = {
  resolution: string;
  note: string;
};

/**
 * Resolves an open shopper report and applies its outcome to the offer:
 * - `offer_unpublished`: unpublishes the offer (`editorUnpublished = true`) and closes open reports on it.
 * - `revalidated`: clears suppression, re-publishes if suppressed/unpublished, records a fresh Price Observation and audit entry, and closes open reports on it.
 * - `invalid_report`: closes this report as invalid; lifts report-driven suppression when no other open reports remain.
 */
export async function resolveOfferReport(
  reportId: string,
  input: ResolveReportInput,
  actor: Actor,
  options: { now?: Date } = {},
): Promise<{ ok: true; offerId: string; productSlug: string } | { ok: false; errors: FieldErrors }> {
  const now = options.now ?? new Date();
  const errors: FieldErrors = {};
  if (!UUID_PATTERN.test(reportId)) errors.reportId = "Invalid report id.";
  const resolution = input.resolution.trim();
  const note = input.note.trim();
  if (!isReportResolution(resolution)) errors.resolution = "Choose a valid resolution.";
  if (note.length > MAX_RESOLUTION_NOTE_LENGTH) {
    errors.note = `Keep the resolution note to ${MAX_RESOLUTION_NOTE_LENGTH} characters or fewer.`;
  }
  if (Object.keys(errors).length) return { ok: false, errors };

  const typedResolution = resolution as ReportResolution;
  return getDb().transaction(async (tx) => {
    const [report] = await tx
      .select({
        id: offerReports.id,
        offerId: offerReports.offerId,
        status: offerReports.status,
      })
      .from(offerReports)
      .where(eq(offerReports.id, reportId.toLowerCase()));
    if (!report) return { ok: false, errors: { reportId: "Report not found." } };
    if (report.status === "resolved") return { ok: false, errors: { reportId: "This report is already resolved." } };

    const [offer] = await tx
      .select({
        id: retailerOffers.id,
        productSlug: products.slug,
        priceMinor: retailerOffers.priceMinor,
        currency: retailerOffers.currency,
        publicationState: retailerOffers.publicationState,
        editorUnpublished: retailerOffers.editorUnpublished,
        suppressedAt: retailerOffers.suppressedAt,
        suppressionReason: retailerOffers.suppressionReason,
        needsMatchReview: retailerOffers.needsMatchReview,
        publicationHoldReasons: retailerOffers.publicationHoldReasons,
        expiresOn: retailerOffers.expiresOn,
      })
      .from(retailerOffers)
      .innerJoin(products, eq(products.id, retailerOffers.productId))
      .where(eq(retailerOffers.id, report.offerId));
    if (!offer) return { ok: false, errors: { reportId: "Offer not found." } };

    // Resolve this report (or all open reports on the offer when taking an offer-wide decision).
    const whereReports =
      typedResolution === "invalid_report"
        ? eq(offerReports.id, report.id)
        : and(eq(offerReports.offerId, offer.id), eq(offerReports.status, "open"));
    await tx
      .update(offerReports)
      .set({
        status: "resolved",
        resolution: typedResolution,
        resolutionNote: note || null,
        resolvedAt: now,
        resolvedById: actor.id,
        resolvedByName: actor.name,
      })
      .where(whereReports);

    await recordAuditEntry(tx, {
      actor,
      entityType: "offer_report",
      entityId: report.id,
      action: `resolved_${typedResolution}`,
      changes: {
        status: { before: "open", after: "resolved" },
        resolution: { before: null, after: typedResolution },
        ...(note ? { resolutionNote: { before: null, after: note } } : {}),
      },
    });

    if (typedResolution === "offer_unpublished") {
      await tx
        .update(retailerOffers)
        .set({
          publicationState: "unpublished",
          editorUnpublished: true,
          suppressedAt: null,
          suppressionReason: null,
          updatedAt: sql`now()`,
        })
        .where(eq(retailerOffers.id, offer.id));
      await recordAuditEntry(tx, {
        actor,
        entityType: "retailer_offer",
        entityId: offer.id,
        action: "unpublished_from_report",
        changes: {
          publicationState: { before: offer.publicationState, after: "unpublished" },
          editorUnpublished: { before: offer.editorUnpublished, after: true },
        },
      });
    } else if (typedResolution === "revalidated") {
      const today = londonDate(now);
      const canPublish =
        !offer.needsMatchReview &&
        offer.publicationHoldReasons.length === 0 &&
        (offer.expiresOn === null || offer.expiresOn >= today);
      const nextState = canPublish ? "published" : offer.publicationState === "published" ? "unpublished" : offer.publicationState;
      await tx
        .update(retailerOffers)
        .set({
          publicationState: nextState,
          editorUnpublished: false,
          suppressedAt: null,
          suppressionReason: null,
          sourceMissingSince: null,
          lastCheckedAt: now,
          updatedAt: sql`now()`,
        })
        .where(eq(retailerOffers.id, offer.id));
      const [auditRow] = await tx
        .insert(auditEntries)
        .values({
          actorId: actor.id,
          actorName: actor.name,
          entityType: "retailer_offer",
          entityId: offer.id,
          action: "revalidated_from_report",
          changes: {
            publicationState: { before: offer.publicationState, after: nextState },
            suppressedAt: { before: offer.suppressedAt, after: null },
          },
        })
        .returning({ id: auditEntries.id });
      await recordPriceObservation(tx, {
        offerId: offer.id,
        price: { amountMinor: offer.priceMinor, currency: offer.currency as Money["currency"] },
        observedAt: now,
        provenance: { source: "editor", editor: actor, auditEntryId: auditRow!.id },
      });
    } else {
      // invalid_report: lift report-driven suppression if no open reports remain.
      const [remaining] = await tx
        .select({ total: count() })
        .from(offerReports)
        .where(and(eq(offerReports.offerId, offer.id), eq(offerReports.status, "open")));
      if ((remaining?.total ?? 0) === 0 && offer.suppressedAt && offer.suppressionReason?.startsWith(REPORT_SUPPRESSION_PREFIX)) {
        await tx
          .update(retailerOffers)
          .set({ suppressedAt: null, suppressionReason: null, updatedAt: sql`now()` })
          .where(eq(retailerOffers.id, offer.id));
        await recordAuditEntry(tx, {
          actor,
          entityType: "retailer_offer",
          entityId: offer.id,
          action: "suppression_cleared",
          changes: { suppressedAt: { before: offer.suppressedAt, after: null } },
        });
      }
    }

    return { ok: true, offerId: offer.id, productSlug: offer.productSlug };
  });
}

export type ReportQualitySummary = {
  totalReports: number;
  openReports: number;
  highRiskOpenReports: number;
  overdueHighRiskReports: number;
  resolvedReports: number;
  confirmedInvalidOffers: number;
  invalidReports: number;
  /** Percentage (0–100) of resolved reports dismissed as invalid; null when no reports are resolved. */
  invalidReportRatePercent: number | null;
};

/** Aggregate shopper-report quality metrics for owner reporting (Issue #12). */
export async function summariseReportQuality(
  options: { since?: Date; before?: Date; now?: Date } = {},
): Promise<ReportQualitySummary> {
  const now = options.now ?? new Date();
  const conditions: SQL[] = [];
  if (options.since) conditions.push(gte(offerReports.createdAt, options.since));
  if (options.before) conditions.push(lt(offerReports.createdAt, options.before));
  const where = conditions.length ? and(...conditions) : undefined;
  const [row] = await getDb()
    .select({
      total: count(),
      open: sql<number>`count(*) filter (where ${offerReports.status} = 'open')`.mapWith(Number),
      highRiskOpen: sql<number>`count(*) filter (where ${offerReports.status} = 'open' and ${offerReports.risk} = 'high')`.mapWith(
        Number,
      ),
      overdueHighRisk: sql<number>`count(*) filter (where ${offerReports.status} = 'open' and ${offerReports.risk} = 'high' and ${offerReports.dueBy} < ${now})`.mapWith(
        Number,
      ),
      resolved: sql<number>`count(*) filter (where ${offerReports.status} = 'resolved')`.mapWith(Number),
      confirmedInvalidOffers: sql<number>`count(*) filter (where ${offerReports.resolution} = 'offer_unpublished')`.mapWith(
        Number,
      ),
      invalidReports: sql<number>`count(*) filter (where ${offerReports.resolution} = 'invalid_report')`.mapWith(Number),
    })
    .from(offerReports)
    .where(where);
  const resolved = row?.resolved ?? 0;
  const invalidReports = row?.invalidReports ?? 0;
  return {
    totalReports: row?.total ?? 0,
    openReports: row?.open ?? 0,
    highRiskOpenReports: row?.highRiskOpen ?? 0,
    overdueHighRiskReports: row?.overdueHighRisk ?? 0,
    resolvedReports: resolved,
    confirmedInvalidOffers: row?.confirmedInvalidOffers ?? 0,
    invalidReports,
    invalidReportRatePercent: resolved > 0 ? Math.round((invalidReports * 1000) / resolved) / 10 : null,
  };
}
