import { describe, expect, it } from "vitest";
import {
  COMMISSION_REPORT_FORMAT,
  parseCommissionReport,
  summariseCommissionEarnings,
  transitionCommission,
  type CommissionSnapshot,
  type IncomingCommission,
} from "./commissions";

const report = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    format: COMMISSION_REPORT_FORMAT,
    period_start: "2026-11-01",
    period_end: "2026-11-30",
    transactions: [
      {
        transaction_id: "TX-1001",
        advertiser_id: "2001",
        status: "pending",
        commission: "12.50",
        currency: "GBP",
        occurred_at: "2026-11-10T11:30:00Z",
        click_reference: "0123456789abcdef0123456789abcdef",
      },
    ],
    ...overrides,
  });

describe("parseCommissionReport", () => {
  it("parses valid network commission reports in GBP pence without shopper identity", () => {
    const parsed = parseCommissionReport(report());
    expect(parsed.periodStart).toBe("2026-11-01");
    expect(parsed.periodEnd).toBe("2026-11-30");
    expect(parsed.rejected).toEqual([]);
    expect(parsed.transactions).toEqual([
      {
        networkTransactionId: "TX-1001",
        advertiserId: "2001",
        status: "pending",
        commissionMinor: 1250,
        reversedAmountMinor: null,
        currency: "GBP",
        occurredAt: new Date("2026-11-10T11:30:00Z"),
        clickReference: "0123456789abcdef0123456789abcdef",
      },
    ]);
  });

  it("rejects transactions containing shopper-level identity fields", () => {
    const parsed = parseCommissionReport(
      report({
        transactions: [
          {
            transaction_id: "TX-PII",
            advertiser_id: "2001",
            status: "approved",
            commission: "8.00",
            currency: "GBP",
            occurred_at: "2026-11-10T11:30:00Z",
            ip_address: "203.0.113.10",
          },
        ],
      }),
    );
    expect(parsed.transactions).toEqual([]);
    expect(parsed.rejected).toHaveLength(1);
    expect(parsed.rejected[0]!.reasons[0]).toMatch(/shopper identity/i);
  });

  it("rejects non-GBP currencies and invalid period ranges", () => {
    expect(() => parseCommissionReport(report({ period_start: "2026-11-30", period_end: "2026-11-01" }))).toThrow(
      /period_end/,
    );
    const parsed = parseCommissionReport(
      report({
        transactions: [
          {
            transaction_id: "TX-USD",
            advertiser_id: "2001",
            status: "approved",
            commission: "5.00",
            currency: "USD",
            occurred_at: "2026-11-10T11:30:00Z",
          },
        ],
      }),
    );
    expect(parsed.transactions).toEqual([]);
    expect(parsed.rejected).toHaveLength(1);
  });
});

describe("transitionCommission", () => {
  const baseIncoming = (overrides: Partial<IncomingCommission> = {}): IncomingCommission => ({
    networkTransactionId: "TX-1",
    advertiserId: "2001",
    status: "pending",
    commissionMinor: 1000,
    reversedAmountMinor: null,
    currency: "GBP",
    occurredAt: new Date("2026-11-10T11:00:00Z"),
    clickReference: null,
    ...overrides,
  });

  it("records a new pending commission with £0 approved and £0 reversed", () => {
    const next = transitionCommission(null, baseIncoming());
    expect(next).toEqual({
      changed: true,
      status: "pending",
      commissionMinor: 1000,
      approvedMinor: 0,
      reversedMinor: 0,
    });
  });

  it("transitions pending -> approved and marks duplicate imports unchanged", () => {
    const pending: CommissionSnapshot = { status: "pending", commissionMinor: 1000, approvedMinor: 0, reversedMinor: 0 };
    expect(transitionCommission(pending, baseIncoming())).toMatchObject({ changed: false });

    const approved = transitionCommission(pending, baseIncoming({ status: "approved", commissionMinor: 1000 }));
    expect(approved).toEqual({
      changed: true,
      status: "approved",
      commissionMinor: 1000,
      approvedMinor: 1000,
      reversedMinor: 0,
    });
    expect(transitionCommission(approved, baseIncoming({ status: "approved", commissionMinor: 1000 }))).toMatchObject({
      changed: false,
    });
  });

  it("subtracts full or partial reversals of approved commissions", () => {
    const approved: CommissionSnapshot = {
      status: "approved",
      commissionMinor: 1000,
      approvedMinor: 1000,
      reversedMinor: 0,
    };
    const fullReversal = transitionCommission(approved, baseIncoming({ status: "reversed", commissionMinor: 1000 }));
    expect(fullReversal).toEqual({
      changed: true,
      status: "reversed",
      commissionMinor: 1000,
      approvedMinor: 1000,
      reversedMinor: 1000,
    });

    const partialReversal = transitionCommission(
      approved,
      baseIncoming({ status: "reversed", commissionMinor: 1000, reversedAmountMinor: 350 }),
    );
    expect(partialReversal).toEqual({
      changed: true,
      status: "reversed",
      commissionMinor: 1000,
      approvedMinor: 1000,
      reversedMinor: 350,
    });
  });

  it("does not subtract a cancelled pending commission from confirmed earnings", () => {
    const pending: CommissionSnapshot = { status: "pending", commissionMinor: 1000, approvedMinor: 0, reversedMinor: 0 };
    const cancelled = transitionCommission(pending, baseIncoming({ status: "reversed", commissionMinor: 1000 }));
    expect(cancelled).toEqual({
      changed: true,
      status: "reversed",
      commissionMinor: 1000,
      approvedMinor: 0,
      reversedMinor: 0,
    });
  });

  it("never regresses approved or reversed rows when an older snapshot is re-imported", () => {
    const approved: CommissionSnapshot = {
      status: "approved",
      commissionMinor: 1000,
      approvedMinor: 1000,
      reversedMinor: 0,
    };
    expect(transitionCommission(approved, baseIncoming({ status: "pending", commissionMinor: 1000 }))).toEqual({
      changed: false,
      ...approved,
    });
    const reversed: CommissionSnapshot = {
      status: "reversed",
      commissionMinor: 1000,
      approvedMinor: 1000,
      reversedMinor: 1000,
    };
    expect(transitionCommission(reversed, baseIncoming({ status: "approved", commissionMinor: 1000 }))).toEqual({
      changed: false,
      ...reversed,
    });
  });
});

describe("summariseCommissionEarnings", () => {
  it("counts only approved commissions net of later reversals as Confirmed Affiliate Earnings", () => {
    const summary = summariseCommissionEarnings([
      // Pending £12.00 — never counted as confirmed earnings
      { status: "pending", commissionMinor: 1200, approvedMinor: 0, reversedMinor: 0 },
      // Approved £20.00 — confirmed £20.00
      { status: "approved", commissionMinor: 2000, approvedMinor: 2000, reversedMinor: 0 },
      // Approved £10.00 then fully reversed — net £0.00
      { status: "reversed", commissionMinor: 1000, approvedMinor: 1000, reversedMinor: 1000 },
      // Approved £8.00 then partially reversed £3.00 — net £5.00
      { status: "reversed", commissionMinor: 800, approvedMinor: 800, reversedMinor: 300 },
      // Pending £5.00 cancelled before approval — £0 approved, £0 post-approval reversal
      { status: "reversed", commissionMinor: 500, approvedMinor: 0, reversedMinor: 0 },
    ]);

    expect(summary).toEqual({
      pendingMinor: 1200,
      pendingCount: 1,
      approvedGrossMinor: 3800,
      approvedCount: 1,
      reversedMinor: 1300,
      reversedCount: 3,
      confirmedEarningsMinor: 2500,
    });
  });
});
