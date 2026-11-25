import { describe, expect, it } from "vitest";
import {
  assessRegionalOffer,
  describeDeliveryCharges,
  describeDeliveryCoverage,
  describeRegionalDelivery,
  offerDelivery,
  type DeliveryTerms,
} from "./delivery";

const gbp = (amountMinor: number) => ({ amountMinor, currency: "GBP" as const });

function terms(overrides: Partial<DeliveryTerms> = {}): DeliveryTerms {
  return { deliversTo: [], doesNotDeliverTo: [], costs: {}, restrictions: null, ...overrides };
}

const restricted = offerDelivery(
  terms({
    deliversTo: ["england", "wales"],
    doesNotDeliverTo: ["scotland"],
    costs: { england: 399, wales: 399 },
  }),
);

describe("offerDelivery", () => {
  it("states each nation's availability and known cost, never a cost where it doesn't deliver", () => {
    const delivery = offerDelivery(
      terms({ deliversTo: ["wales"], doesNotDeliverTo: ["scotland"], costs: { wales: 0, scotland: 500 } }),
    );
    expect(delivery.regions).toEqual([
      { region: "england", availability: "unknown", cost: null },
      { region: "scotland", availability: "unavailable", cost: null },
      { region: "wales", availability: "available", cost: gbp(0) },
      { region: "northern_ireland", availability: "unknown", cost: null },
    ]);
  });
});

describe("describeDeliveryCoverage", () => {
  it("summarises nationwide delivery", () => {
    const nationwide = offerDelivery(terms({ deliversTo: ["england", "scotland", "wales", "northern_ireland"] }));
    expect(describeDeliveryCoverage(nationwide)).toBe("Delivers across the UK");
  });

  it("names where it delivers, where it doesn't and where it isn't known", () => {
    expect(describeDeliveryCoverage(restricted)).toBe(
      "Delivers to England and Wales · Doesn’t deliver to Scotland · Northern Ireland not confirmed",
    );
  });

  it("says when the source stated no regions", () => {
    expect(describeDeliveryCoverage(offerDelivery(terms()))).toBe("Delivery regions not stated");
    expect(describeDeliveryCoverage(offerDelivery(terms({ doesNotDeliverTo: ["northern_ireland"] })))).toBe(
      "Doesn’t deliver to Northern Ireland · England, Scotland and Wales not confirmed",
    );
  });
});

describe("describeDeliveryCharges", () => {
  it("groups known charges by amount and names nations whose charge isn't stated", () => {
    const mixed = offerDelivery(
      terms({
        deliversTo: ["england", "scotland", "wales", "northern_ireland"],
        costs: { england: 0, scotland: 599, wales: 0 },
      }),
    );
    expect(describeDeliveryCharges(mixed)).toEqual([
      "Free delivery to England and Wales",
      "£5.99 delivery to Scotland",
      "Delivery charge not stated for Northern Ireland",
    ]);
  });

  it("collapses one charge everywhere into a UK-wide line, and lists nothing where it doesn't deliver", () => {
    const free = offerDelivery(
      terms({
        deliversTo: ["england", "scotland", "wales", "northern_ireland"],
        costs: { england: 0, scotland: 0, wales: 0, northern_ireland: 0 },
      }),
    );
    expect(describeDeliveryCharges(free)).toEqual(["Free delivery across the UK"]);
    expect(describeDeliveryCharges(restricted)).toEqual(["£3.99 delivery to England and Wales"]);
    expect(describeDeliveryCharges(offerDelivery(terms()))).toEqual([]);
  });
});

describe("assessRegionalOffer", () => {
  const price = gbp(8950);

  it("adds a known delivery charge to the item price where the offer delivers", () => {
    const regional = assessRegionalOffer({ delivery: restricted, region: "wales", price, priceWithCode: null });
    expect(regional).toEqual({
      region: "wales",
      availability: "available",
      deliveryCost: gbp(399),
      deliveredTotal: { total: gbp(9349), itemPrice: price, code: null },
    });
    expect(describeRegionalDelivery(regional)).toBe("£3.99 delivery to Wales");
  });

  it("uses the price with a Coupon Code only when its saving counts", () => {
    const regional = assessRegionalOffer({
      delivery: restricted,
      region: "england",
      price,
      priceWithCode: { code: "SAVE5", price: gbp(8450) },
    });
    expect(regional.deliveredTotal).toEqual({ total: gbp(8849), itemPrice: gbp(8450), code: "SAVE5" });
  });

  it("never guesses a total when the charge or availability isn't known", () => {
    const unknownCharge = offerDelivery(terms({ deliversTo: ["scotland"] }));
    const noCharge = assessRegionalOffer({ delivery: unknownCharge, region: "scotland", price, priceWithCode: null });
    expect(noCharge).toMatchObject({ availability: "available", deliveryCost: null, deliveredTotal: null });
    expect(describeRegionalDelivery(noCharge)).toBe("Delivers to Scotland – delivery charge not stated");

    const unconfirmed = assessRegionalOffer({
      delivery: restricted,
      region: "northern_ireland",
      price,
      priceWithCode: null,
    });
    expect(unconfirmed).toMatchObject({ availability: "unknown", deliveredTotal: null });
    expect(describeRegionalDelivery(unconfirmed)).toBe("Delivery to Northern Ireland not confirmed");

    const unavailable = assessRegionalOffer({ delivery: restricted, region: "scotland", price, priceWithCode: null });
    expect(unavailable).toMatchObject({ availability: "unavailable", deliveredTotal: null });
    expect(describeRegionalDelivery(unavailable)).toBe("Doesn’t deliver to Scotland");
  });

  it("describes free delivery to a nation", () => {
    const free = offerDelivery(terms({ deliversTo: ["england"], costs: { england: 0 } }));
    const regional = assessRegionalOffer({ delivery: free, region: "england", price, priceWithCode: null });
    expect(describeRegionalDelivery(regional)).toBe("Free delivery to England");
    expect(regional.deliveredTotal?.total).toEqual(price);
  });
});
