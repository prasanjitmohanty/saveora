import { describe, expect, it } from "vitest";
import {
  CORROBORATION_THRESHOLD,
  EXPIRED_PAGE_GRACE_DAYS,
  addUkBusinessDays,
  assessExpiredProductState,
  assessReportImpact,
  reportDueBy,
  reportRiskFor,
} from "./freshness";

describe("reportRiskFor", () => {
  it("classifies wrong_price and misleading_terms as high risk immediately", () => {
    expect(reportRiskFor("wrong_price", 1)).toBe("high");
    expect(reportRiskFor("misleading_terms", 1)).toBe("high");
  });

  it("classifies single dead_link and expired_offer reports as standard until corroborated", () => {
    expect(reportRiskFor("dead_link", 1)).toBe("standard");
    expect(reportRiskFor("expired_offer", 1)).toBe("standard");
    expect(reportRiskFor("dead_link", CORROBORATION_THRESHOLD)).toBe("high");
    expect(reportRiskFor("expired_offer", CORROBORATION_THRESHOLD)).toBe("high");
  });
});

describe("addUkBusinessDays & reportDueBy", () => {
  it("advances one business day on weekdays", () => {
    // Wednesday 2026-11-25 -> Thursday 2026-11-26
    expect(addUkBusinessDays(new Date("2026-11-25T10:30:00Z"), 1).toISOString()).toBe("2026-11-26T10:30:00.000Z");
  });

  it("skips weekends (Friday -> Monday is 1 UK business day)", () => {
    // Friday 2026-11-27 -> Monday 2026-11-30
    expect(addUkBusinessDays(new Date("2026-11-27T14:00:00Z"), 1).toISOString()).toBe("2026-11-30T14:00:00.000Z");
  });

  it("handles Saturday submissions so 1 business day lands on Monday", () => {
    // Saturday 2026-11-28 -> Monday 2026-11-30
    expect(addUkBusinessDays(new Date("2026-11-28T11:00:00Z"), 1).toISOString()).toBe("2026-11-30T11:00:00.000Z");
  });

  it("sets 1 business day for high-risk reports and 3 business days for standard reports", () => {
    const wednesday = new Date("2026-11-25T10:00:00Z");
    expect(reportDueBy("high", wednesday).toISOString()).toBe("2026-11-26T10:00:00.000Z");
    expect(reportDueBy("standard", wednesday).toISOString()).toBe("2026-11-30T10:00:00.000Z");
  });
});

describe("assessReportImpact", () => {
  it("leaves offers and claims untouched when there are no open reports", () => {
    expect(assessReportImpact(0)).toEqual({ suppressSavingsClaims: false, suppressOffer: false });
  });

  it("removes unsupported savings claims without suppressing the offer on a single report", () => {
    expect(assessReportImpact(1)).toEqual({ suppressSavingsClaims: true, suppressOffer: false });
  });

  it("suppresses both claims and the offer once reports are corroborated", () => {
    expect(assessReportImpact(CORROBORATION_THRESHOLD)).toEqual({
      suppressSavingsClaims: true,
      suppressOffer: true,
    });
  });
});

describe("assessExpiredProductState", () => {
  const now = new Date("2026-11-25T12:00:00Z");
  const dayMs = 24 * 60 * 60 * 1000;

  it("returns none when a product has never had ended offers", () => {
    expect(assessExpiredProductState([], now)).toBe("none");
  });

  it("returns expired while the latest ended offer is within the grace period", () => {
    expect(EXPIRED_PAGE_GRACE_DAYS).toBe(30);
    expect(assessExpiredProductState([new Date(now.getTime() - 5 * dayMs)], now)).toBe("expired");
    expect(
      assessExpiredProductState([new Date(now.getTime() - 45 * dayMs), new Date(now.getTime() - 10 * dayMs)], now),
    ).toBe("expired");
  });

  it("returns gone once all ended offers are past the grace period", () => {
    expect(assessExpiredProductState([new Date(now.getTime() - (EXPIRED_PAGE_GRACE_DAYS + 1) * dayMs)], now)).toBe(
      "gone",
    );
  });
});
