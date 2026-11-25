import { describe, expect, it } from "vitest";
import { parseDeliveryRestrictions } from "./delivery-restrictions";

describe("parseDeliveryRestrictions", () => {
  it("reads nations a source says it doesn't deliver to", () => {
    expect(parseDeliveryRestrictions("Not available in Northern Ireland")).toEqual({
      availability: { northern_ireland: "unavailable" },
      understood: true,
    });
    expect(parseDeliveryRestrictions("No delivery to Scotland or Northern Ireland.")).toEqual({
      availability: { scotland: "unavailable", northern_ireland: "unavailable" },
      understood: true,
    });
    expect(parseDeliveryRestrictions("  Doesn’t deliver to N. Ireland  ")).toEqual({
      availability: { northern_ireland: "unavailable" },
      understood: true,
    });
  });

  it("reads delivery limited to named nations as not delivering to the others", () => {
    expect(parseDeliveryRestrictions("England and Wales only")).toEqual({
      availability: { england: "available", wales: "available", scotland: "unavailable", northern_ireland: "unavailable" },
      understood: true,
    });
    expect(parseDeliveryRestrictions("We only deliver to England")).toEqual({
      availability: { england: "available", scotland: "unavailable", wales: "unavailable", northern_ireland: "unavailable" },
      understood: true,
    });
  });

  it("reads UK-wide delivery as every nation", () => {
    const everywhere = {
      availability: { england: "available", scotland: "available", wales: "available", northern_ireland: "available" },
      understood: true,
    };
    expect(parseDeliveryRestrictions("UK-wide delivery")).toEqual(everywhere);
    expect(parseDeliveryRestrictions("Delivers across the UK")).toEqual(everywhere);
  });

  it("ignores Crown Dependencies, which aren't launch nations", () => {
    expect(parseDeliveryRestrictions("No delivery to Northern Ireland, Isle of Man or the Channel Islands")).toEqual({
      availability: { northern_ireland: "unavailable" },
      understood: true,
    });
  });

  it("keeps only unambiguous statements and flags any text it can't read", () => {
    expect(parseDeliveryRestrictions("UK mainland only")).toEqual({ availability: {}, understood: false });
    expect(parseDeliveryRestrictions("No delivery to Northern Ireland. Highlands and islands surcharge applies.")).toEqual({
      availability: { northern_ireland: "unavailable" },
      understood: false,
    });
    expect(parseDeliveryRestrictions("No delivery to Isle of Wight or Scotland")).toEqual({
      availability: {},
      understood: false,
    });
  });

  it("drops a nation the text contradicts itself about", () => {
    expect(parseDeliveryRestrictions("England only; not available in England")).toEqual({
      availability: { scotland: "unavailable", wales: "unavailable", northern_ireland: "unavailable" },
      understood: false,
    });
  });
});
