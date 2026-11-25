// Pure freshness, expiry lifecycle, and shopper-report triage rules.
// Every time-dependent rule takes `now` as an explicit argument.
import { londonDate } from "@/lib/london-time";
import type { ReportReason, ReportResolution, ReportRisk } from "./schema";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days an expired Product page stays visible (noindex, with live alternatives) before returning 404. */
export const EXPIRED_PAGE_GRACE_DAYS = 30;

/** Open shopper reports on one offer needed to suppress it automatically before editorial review. */
export const CORROBORATION_THRESHOLD = 2;

export const reportReasonLabels: Record<ReportReason, string> = {
  wrong_price: "Wrong price",
  dead_link: "Dead link",
  expired_offer: "Expired offer",
  misleading_terms: "Misleading terms",
};

export const reportRiskLabels: Record<ReportRisk, string> = {
  high: "High risk",
  standard: "Standard",
};

export const reportResolutionLabels: Record<ReportResolution, string> = {
  revalidated: "Revalidated and kept live",
  offer_unpublished: "Offer unpublished",
  invalid_report: "Dismissed as invalid report",
};

/**
 * Wrong price and misleading terms can directly mislead UK shoppers, so they
 * are always high risk (reviewed within 1 UK business day). Dead links and
 * expired-offer reports become high risk once corroborated.
 */
export function reportRiskFor(reason: ReportReason, openReportCount: number): ReportRisk {
  if (reason === "wrong_price" || reason === "misleading_terms") return "high";
  return openReportCount >= CORROBORATION_THRESHOLD ? "high" : "standard";
}

/**
 * Advances `from` by `businessDays` UK working days (Monday–Friday in Europe/London),
 * keeping the wall-clock time of day.
 */
export function addUkBusinessDays(from: Date, businessDays: number): Date {
  let cursor = new Date(from.getTime());
  let remaining = businessDays;
  while (remaining > 0) {
    cursor = new Date(cursor.getTime() + DAY_MS);
    const [y, m, d] = londonDate(cursor).split("-").map(Number);
    const dayOfWeek = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) remaining--;
  }
  return cursor;
}

/** Target review deadline: 1 UK business day for high-risk reports, 3 for standard. */
export function reportDueBy(risk: ReportRisk, submittedAt: Date): Date {
  return addUkBusinessDays(submittedAt, risk === "high" ? 1 : 3);
}

/**
 * Effect of open shopper reports on a Retailer Offer: a single report removes
 * unsupported savings claims while checking without suppressing the offer;
 * corroborated reports suppress the offer pending editorial review.
 */
export function assessReportImpact(openReportCount: number): {
  suppressSavingsClaims: boolean;
  suppressOffer: boolean;
} {
  if (openReportCount <= 0) return { suppressSavingsClaims: false, suppressOffer: false };
  return {
    suppressSavingsClaims: true,
    suppressOffer: openReportCount >= CORROBORATION_THRESHOLD,
  };
}

export type ExpiredProductState = "none" | "expired" | "gone";

/**
 * Lifecycle of a Product page with no live offers:
 * - `none`: never had ended offers (show empty state, noindex).
 * - `expired`: latest ended offer ended within `EXPIRED_PAGE_GRACE_DAYS` (show expired state + live alternatives, noindex).
 * - `gone`: all ended offers ended more than `EXPIRED_PAGE_GRACE_DAYS` ago (return 404, never redirect to another Product).
 */
export function assessExpiredProductState(endedAtDates: readonly Date[], now: Date): ExpiredProductState {
  if (!endedAtDates.length) return "none";
  const latestEndedMs = Math.max(...endedAtDates.map((date) => date.getTime()));
  return now.getTime() - latestEndedMs <= EXPIRED_PAGE_GRACE_DAYS * DAY_MS ? "expired" : "gone";
}
