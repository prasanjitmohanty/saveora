import {
  deliveryFieldNames,
  deliveryRegionLabels,
  deliveryRegions,
  listRetailers,
  stockStatuses,
  stockStatusLabels,
  vatBases,
  vatBasisLabels,
  type DeliveryRegion,
} from "@/modules/catalog";
import type { Option } from "../_components/fields";

/** A nation's delivery fields on the offer form. */
export type NationFields = { region: DeliveryRegion; label: string; availabilityName: string; costName: string };

export type OfferFormOptions = {
  retailers: Option[];
  vatBases: Option[];
  stockStatuses: Option[];
  nations: NationFields[];
  deliveryAvailabilities: Option[];
  couponEligibility: Option[];
  couponStackable: Option[];
};

/** Choices for the Retailer Offer form, resolved on the server. */
export async function offerFormOptions(): Promise<OfferFormOptions> {
  const retailers = await listRetailers();
  return {
    retailers: retailers.map((retailer) => ({ value: retailer.slug, label: retailer.name })),
    vatBases: [...vatBases]
      .sort((a, b) => (a === "not_stated" ? -1 : b === "not_stated" ? 1 : 0))
      .map((basis) => ({ value: basis, label: vatBasisLabels[basis] })),
    stockStatuses: stockStatuses.map((status) => ({ value: status, label: stockStatusLabels[status] })),
    nations: deliveryRegions.map((region) => {
      const names = deliveryFieldNames(region);
      return { region, label: deliveryRegionLabels[region], availabilityName: names.availability, costName: names.cost };
    }),
    deliveryAvailabilities: [
      { value: "available", label: "Delivers here" },
      { value: "unavailable", label: "Doesn’t deliver here" },
      { value: "unknown", label: "Not known" },
    ],
    couponEligibility: [
      { value: "not_stated", label: "Not stated by the source" },
      { value: "everyone", label: "Every shopper" },
      { value: "restricted", label: "Only some shoppers (describe below)" },
    ],
    couponStackable: [
      { value: "not_stated", label: "Not stated by the source" },
      { value: "yes", label: "Yes, the source says so" },
      { value: "no", label: "No, the source says not" },
    ],
  };
}
