import { describe, expect, it } from "vitest";
import { RAW_CLICK_RETENTION_DAYS, rawClickRetentionCutoff } from "./retention";

describe("rawClickRetentionCutoff", () => {
  it("keeps raw clicks for 90 days and rolls up whole London days before that cutoff (GMT -> BST)", () => {
    // 2026-11-25 is in GMT; 90 calendar days earlier is 2026-08-27, which is in BST (UTC+1).
    const cutoff = rawClickRetentionCutoff(new Date("2026-11-25T15:30:00Z"));
    expect(RAW_CLICK_RETENTION_DAYS).toBe(90);
    expect(cutoff.cutoffDay).toBe("2026-08-27");
    // Midnight 2026-08-27 Europe/London is 2026-08-26T23:00:00Z.
    expect(cutoff.cutoffBefore.toISOString()).toBe("2026-08-26T23:00:00.000Z");
  });

  it("handles BST -> GMT across the spring transition", () => {
    // 2026-05-01 is in BST; 90 calendar days earlier is 2026-01-31, which is in GMT (UTC+0).
    const cutoff = rawClickRetentionCutoff(new Date("2026-05-01T12:00:00Z"));
    expect(cutoff.cutoffDay).toBe("2026-01-31");
    expect(cutoff.cutoffBefore.toISOString()).toBe("2026-01-31T00:00:00.000Z");
  });

  it("uses the London date of now around midnight in BST", () => {
    // 2026-07-10T23:30:00Z is already 2026-07-11 00:30 in Europe/London (BST).
    // 90 calendar days before 2026-07-11 is 2026-04-12 (BST).
    const cutoff = rawClickRetentionCutoff(new Date("2026-07-10T23:30:00Z"));
    expect(cutoff.cutoffDay).toBe("2026-04-12");
    expect(cutoff.cutoffBefore.toISOString()).toBe("2026-04-11T23:00:00.000Z");
  });

  it("handles leap years accurately", () => {
    // 2028 is a leap year: 90 days before 2028-03-01 is 2027-12-02 (GMT).
    const cutoff = rawClickRetentionCutoff(new Date("2028-03-01T10:00:00Z"));
    expect(cutoff.cutoffDay).toBe("2027-12-02");
    expect(cutoff.cutoffBefore.toISOString()).toBe("2027-12-02T00:00:00.000Z");
  });
});
