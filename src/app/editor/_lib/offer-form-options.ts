import {
  deliveryRegionLabels,
  deliveryRegions,
  listRetailers,
  stockStatuses,
  stockStatusLabels,
} from "@/modules/catalog";
import type { Option } from "../_components/fields";

export type OfferFormOptions = {
  retailers: Option[];
  stockStatuses: Option[];
  deliveryRegions: Option[];
  couponEligibility: Option[];
  couponStackable: Option[];
};

/** Choices for the Retailer Offer form, resolved on the server. */
export async function offerFormOptions(): Promise<OfferFormOptions> {
  const retailers = await listRetailers();
  return {
    retailers: retailers.map((retailer) => ({ value: retailer.slug, label: retailer.name })),
    stockStatuses: stockStatuses.map((status) => ({ value: status, label: stockStatusLabels[status] })),
    deliveryRegions: deliveryRegions.map((region) => ({ value: region, label: deliveryRegionLabels[region] })),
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
