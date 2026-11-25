import { describe, expect, it } from "vitest";
import { instantToLondonLocal, londonDate, londonLocalToInstant } from "./london-time";

describe("londonLocalToInstant", () => {
  it("reads winter times as GMT", () => {
    expect(londonLocalToInstant("2026-11-20T09:30")?.toISOString()).toBe("2026-11-20T09:30:00.000Z");
  });

  it("reads summer times as BST", () => {
    expect(londonLocalToInstant("2026-07-01T09:30")?.toISOString()).toBe("2026-07-01T08:30:00.000Z");
  });

  it("reads times either side of the spring-forward change", () => {
    expect(londonLocalToInstant("2026-03-29T00:30")?.toISOString()).toBe("2026-03-29T00:30:00.000Z");
    expect(londonLocalToInstant("2026-03-29T02:30")?.toISOString()).toBe("2026-03-29T01:30:00.000Z");
  });

  it.each(["", "2026-11-20", "2026-13-01T10:00", "2026-02-30T10:00", "yesterday"])("rejects %j", (input) => {
    expect(londonLocalToInstant(input)).toBeNull();
  });
});

describe("instantToLondonLocal", () => {
  it("formats an instant as a London datetime-local value", () => {
    expect(instantToLondonLocal(new Date("2026-07-01T08:30:00Z"))).toBe("2026-07-01T09:30");
    expect(instantToLondonLocal(new Date("2026-11-20T09:30:00Z"))).toBe("2026-11-20T09:30");
  });
});

describe("londonDate", () => {
  it("uses the London calendar date", () => {
    expect(londonDate(new Date("2026-06-30T23:30:00Z"))).toBe("2026-07-01");
    expect(londonDate(new Date("2026-12-31T23:30:00Z"))).toBe("2026-12-31");
  });
});
