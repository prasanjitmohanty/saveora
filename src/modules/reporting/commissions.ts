// Pure rules for parsing affiliate-network commission reports, transitioning
// pending -> approved -> reversed states idempotently, and computing Confirmed
// Affiliate Earnings (approved net of later reversals; pending excluded).
import { isCalendarDate } from "@/lib/london-time";
import { parsePounds } from "@/lib/money";
import { commissionStatuses, type CommissionStatus } from "./schema";

export const COMMISSION_REPORT_FORMAT = "saveora-commission-report/v1";

/** Fields that must never enter commission reports because they identify a shopper. */
const FORBIDDEN_IDENTITY_FIELDS = new Set([
  "ip",
  "ip_address",
  "ipaddress",
  "user_id",
  "userid",
  "shopper_id",
  "shopperid",
  "customer_id",
  "customerid",
  "email",
  "fingerprint",
  "cookie",
  "cookie_id",
  "device_id",
  "user_agent",
]);

export type IncomingCommission = {
  networkTransactionId: string;
  advertiserId: string;
  status: CommissionStatus;
  commissionMinor: number;
  /** Optional explicit reversed amount for partial clawbacks; null means full reversal when status === "reversed". */
  reversedAmountMinor: number | null;
  currency: "GBP";
  occurredAt: Date;
  clickReference: string | null;
};

export type RejectedCommissionRow = {
  position: number;
  transactionId: string | null;
  reasons: string[];
};

export type ParsedCommissionReport = {
  periodStart: string;
  periodEnd: string;
  transactions: IncomingCommission[];
  rejected: RejectedCommissionRow[];
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCommissionStatus(value: unknown): value is CommissionStatus {
  return typeof value === "string" && (commissionStatuses as readonly string[]).includes(value);
}

/** Parses and validates a network commission report JSON string. */
export function parseCommissionReport(content: string): ParsedCommissionReport {
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    throw new Error("Commission report is not valid JSON");
  }
  if (!isObject(raw)) throw new Error("Commission report must be a JSON object");
  if (raw.format !== COMMISSION_REPORT_FORMAT) {
    throw new Error(`Unsupported commission report format (expected "${COMMISSION_REPORT_FORMAT}")`);
  }
  const periodStart = typeof raw.period_start === "string" ? raw.period_start.trim() : "";
  const periodEnd = typeof raw.period_end === "string" ? raw.period_end.trim() : "";
  if (!isCalendarDate(periodStart) || !isCalendarDate(periodEnd)) {
    throw new Error("Commission report needs valid YYYY-MM-DD period_start and period_end dates");
  }
  if (periodEnd < periodStart) {
    throw new Error("Commission report period_end must be on or after period_start");
  }
  if (!Array.isArray(raw.transactions)) {
    throw new Error("Commission report must contain a transactions array");
  }

  const transactions: IncomingCommission[] = [];
  const rejected: RejectedCommissionRow[] = [];
  const seenTransactionIds = new Set<string>();

  raw.transactions.forEach((entry, index) => {
    const position = index + 1;
    if (!isObject(entry)) {
      rejected.push({ position, transactionId: null, reasons: ["Transaction entry must be an object"] });
      return;
    }
    const reasons: string[] = [];
    const transactionId = typeof entry.transaction_id === "string" ? entry.transaction_id.trim() : "";
    if (!transactionId) reasons.push("Missing transaction_id");
    else if (seenTransactionIds.has(transactionId)) {
      reasons.push(`Duplicate transaction_id "${transactionId}" in the same report`);
    } else {
      seenTransactionIds.add(transactionId);
    }

    const forbidden = Object.keys(entry).filter((key) => FORBIDDEN_IDENTITY_FIELDS.has(key.toLowerCase()));
    if (forbidden.length) {
      reasons.push(`Contains disallowed shopper identity fields (${forbidden.join(", ")})`);
    }

    const advertiserId = typeof entry.advertiser_id === "string" ? entry.advertiser_id.trim() : "";
    if (!advertiserId) reasons.push("Missing advertiser_id");

    if (!isCommissionStatus(entry.status)) {
      reasons.push(`Unsupported status (expected ${commissionStatuses.join(", ")})`);
    }

    const currency = typeof entry.currency === "string" ? entry.currency.trim().toUpperCase() : "";
    if (currency !== "GBP") reasons.push("Only GBP commissions are supported");

    const commissionStr = typeof entry.commission === "string" ? entry.commission : String(entry.commission ?? "");
    const commissionMinor = parsePounds(commissionStr);
    if (commissionMinor === null || commissionMinor < 0) reasons.push("Invalid GBP commission amount");

    let reversedAmountMinor: number | null = null;
    if (entry.reversed_amount !== undefined && entry.reversed_amount !== null && entry.reversed_amount !== "") {
      const parsed = parsePounds(String(entry.reversed_amount));
      if (parsed === null || parsed < 0) reasons.push("Invalid GBP reversed_amount");
      else reversedAmountMinor = parsed;
    }

    const occurredRaw = typeof entry.occurred_at === "string" ? entry.occurred_at.trim() : "";
    const occurredAt = new Date(occurredRaw);
    if (!occurredRaw || Number.isNaN(occurredAt.getTime())) reasons.push("Invalid occurred_at timestamp");

    let clickReference: string | null = null;
    if (entry.click_reference !== undefined && entry.click_reference !== null && entry.click_reference !== "") {
      if (typeof entry.click_reference !== "string" || !/^[0-9a-zA-Z_-]{8,64}$/.test(entry.click_reference.trim())) {
        reasons.push("Invalid click_reference format");
      } else {
        clickReference = entry.click_reference.trim();
      }
    }

    if (reasons.length) {
      rejected.push({ position, transactionId: transactionId || null, reasons });
      return;
    }

    transactions.push({
      networkTransactionId: transactionId,
      advertiserId,
      status: entry.status as CommissionStatus,
      commissionMinor: commissionMinor!,
      reversedAmountMinor,
      currency: "GBP",
      occurredAt,
      clickReference,
    });
  });

  return { periodStart, periodEnd, transactions, rejected };
}

export type CommissionSnapshot = {
  status: CommissionStatus;
  commissionMinor: number;
  approvedMinor: number;
  reversedMinor: number;
};

export type CommissionTransition = CommissionSnapshot & { changed: boolean };

/**
 * Computes the next persisted state for a network commission transaction.
 * Duplicate imports produce `changed: false`. Only commissions that reached
 * `approved` ever contribute to `approvedMinor` or `reversedMinor`, so
 * cancelling a pending commission never creates a negative deduction against
 * other confirmed earnings.
 */
export function transitionCommission(
  existing: CommissionSnapshot | null,
  incoming: IncomingCommission,
): CommissionTransition {
  // Never regress an approved or reversed commission back to pending, and never
  // wipe a reversal if an older approved snapshot is re-imported.
  if (existing) {
    if (incoming.status === "pending" && existing.status !== "pending") {
      return { changed: false, ...existing };
    }
    if (incoming.status === "approved" && existing.status === "reversed") {
      return { changed: false, ...existing };
    }
  }

  let approvedMinor = existing?.approvedMinor ?? 0;
  let reversedMinor = existing?.reversedMinor ?? 0;
  const commissionMinor = incoming.commissionMinor;

  if (incoming.status === "pending") {
    approvedMinor = 0;
    reversedMinor = 0;
  } else if (incoming.status === "approved") {
    approvedMinor = commissionMinor;
    reversedMinor = 0;
  } else if (incoming.status === "reversed") {
    if (approvedMinor > 0) {
      const requested = incoming.reversedAmountMinor ?? approvedMinor;
      reversedMinor = Math.min(approvedMinor, Math.max(0, requested));
    } else {
      reversedMinor = 0;
    }
  }

  const changed =
    !existing ||
    existing.status !== incoming.status ||
    existing.commissionMinor !== commissionMinor ||
    existing.approvedMinor !== approvedMinor ||
    existing.reversedMinor !== reversedMinor;

  return {
    changed,
    status: incoming.status,
    commissionMinor,
    approvedMinor,
    reversedMinor,
  };
}

export type CommissionEarningsSummary = {
  /** Sum of currently pending commissions (pence); never counted in Confirmed Affiliate Earnings. */
  pendingMinor: number;
  pendingCount: number;
  /** Gross commissions approved by the network (pence). */
  approvedGrossMinor: number;
  /** Count of commissions currently in `approved` state. */
  approvedCount: number;
  /** Post-approval reversals deducted from approved commissions (pence). */
  reversedMinor: number;
  /** Count of commissions currently in `reversed` state. */
  reversedCount: number;
  /** Confirmed Affiliate Earnings = `approvedGrossMinor - reversedMinor` (pence). */
  confirmedEarningsMinor: number;
};

/** Aggregates pending, approved, reversed, and Confirmed Affiliate Earnings across rows. */
export function summariseCommissionEarnings(rows: readonly CommissionSnapshot[]): CommissionEarningsSummary {
  let pendingMinor = 0;
  let pendingCount = 0;
  let approvedGrossMinor = 0;
  let approvedCount = 0;
  let reversedMinor = 0;
  let reversedCount = 0;

  for (const row of rows) {
    if (row.status === "pending") {
      pendingMinor += row.commissionMinor;
      pendingCount += 1;
    } else if (row.status === "approved") {
      approvedCount += 1;
    } else {
      reversedCount += 1;
    }
    approvedGrossMinor += row.approvedMinor;
    reversedMinor += row.reversedMinor;
  }

  return {
    pendingMinor,
    pendingCount,
    approvedGrossMinor,
    approvedCount,
    reversedMinor,
    reversedCount,
    confirmedEarningsMinor: approvedGrossMinor - reversedMinor,
  };
}
