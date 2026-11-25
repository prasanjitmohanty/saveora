"use server";

// Console Server Actions. Each one authorises the editor on the server before
// touching data, whatever page rendered the form.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  confirmOfferMatch,
  createManualOffer,
  createProduct,
  deliveryFieldNames,
  deliveryRegions,
  flagOfferMatchForReview,
  publishOffer,
  resolveOfferReport,
  unpublishOffer,
  updateProduct,
  updateRetailerOffer,
  type DeliveryRegion,
  type NationDeliveryDraft,
  type OfferDraft,
  type ProductDraft,
  type ProductReference,
} from "@/modules/catalog";
import { actorFor } from "./_lib/actor";
import { failed, stringValue, succeeded, type FormState } from "./_lib/form-state";
import { requireEditor } from "./_lib/require-editor";

function productDraft(formData: FormData): ProductDraft {
  return {
    brand: stringValue(formData, "brand"),
    name: stringValue(formData, "name"),
    variantAttributes: stringValue(formData, "variantAttributes"),
    gtin: stringValue(formData, "gtin"),
    mpn: stringValue(formData, "mpn"),
    categorySlug: stringValue(formData, "category"),
    bundleItems: stringValue(formData, "bundleItems"),
  };
}

function deliveryDraft(formData: FormData): Record<DeliveryRegion, NationDeliveryDraft> {
  const delivery = {} as Record<DeliveryRegion, NationDeliveryDraft>;
  for (const region of deliveryRegions) {
    const names = deliveryFieldNames(region);
    delivery[region] = { availability: stringValue(formData, names.availability), cost: stringValue(formData, names.cost) };
  }
  return delivery;
}

function offerDraft(formData: FormData): OfferDraft {
  return {
    retailerSlug: stringValue(formData, "retailer"),
    price: stringValue(formData, "price"),
    vatBasis: stringValue(formData, "vatBasis"),
    stockStatus: stringValue(formData, "stockStatus"),
    retailerUrl: stringValue(formData, "retailerUrl"),
    delivery: deliveryDraft(formData),
    deliveryRestrictions: stringValue(formData, "deliveryRestrictions"),
    purchaseConditions: stringValue(formData, "purchaseConditions"),
    sourceDetails: stringValue(formData, "sourceDetails"),
    expiresOn: stringValue(formData, "expiresOn"),
    recheckOn: stringValue(formData, "recheckOn"),
    comparisonPrice: stringValue(formData, "comparisonPrice"),
    comparisonPriceSource: stringValue(formData, "comparisonPriceSource"),
    comparisonPriceObservedAt: stringValue(formData, "comparisonPriceObservedAt"),
    couponCode: stringValue(formData, "couponCode"),
    couponReduction: stringValue(formData, "couponReduction"),
    couponMinimumSpend: stringValue(formData, "couponMinimumSpend"),
    couponEligibility: stringValue(formData, "couponEligibility"),
    couponRestriction: stringValue(formData, "couponRestriction"),
    couponStackable: stringValue(formData, "couponStackable"),
    couponTerms: stringValue(formData, "couponTerms"),
    couponExpiresOn: stringValue(formData, "couponExpiresOn"),
    couponSource: stringValue(formData, "couponSource"),
    cashbackAmount: stringValue(formData, "cashbackAmount"),
    cashbackEligibility: stringValue(formData, "cashbackEligibility"),
    cashbackRedemption: stringValue(formData, "cashbackRedemption"),
    cashbackExpiresOn: stringValue(formData, "cashbackExpiresOn"),
    cashbackSource: stringValue(formData, "cashbackSource"),
  };
}

export type ProductFormState = FormState & { existingProduct?: ProductReference };

export async function createProductAction(_state: ProductFormState, formData: FormData): Promise<ProductFormState> {
  const editor = await requireEditor("catalog:edit");
  const result = await createProduct(productDraft(formData), actorFor(editor));
  if (!result.ok) return { ...failed(formData, result.errors), existingProduct: result.existingProduct };
  redirect(`/editor/products/${result.productId}`);
}

export async function updateProductAction(
  productId: string,
  _state: ProductFormState,
  formData: FormData,
): Promise<ProductFormState> {
  const editor = await requireEditor("catalog:edit");
  const result = await updateProduct(productId, productDraft(formData), actorFor(editor));
  if (!result.ok) return { ...failed(formData, result.errors), existingProduct: result.existingProduct };
  revalidatePath(`/editor/products/${productId}`);
  return succeeded("Changes saved");
}

export async function createOfferAction(productId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const editor = await requireEditor("catalog:edit");
  const result = await createManualOffer(productId, offerDraft(formData), actorFor(editor));
  if (!result.ok) return failed(formData, result.errors);
  redirect(`/editor/offers/${result.offerId}`);
}

export async function updateOfferAction(offerId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const editor = await requireEditor("catalog:edit");
  const result = await updateRetailerOffer(offerId, offerDraft(formData), actorFor(editor));
  if (!result.ok) return failed(formData, result.errors);
  revalidatePath(`/editor/offers/${offerId}`);
  return succeeded("Changes saved");
}

export async function publishOfferAction(offerId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const editor = await requireEditor("offers:publish");
  const result = await publishOffer(offerId, actorFor(editor));
  if (!result.ok) return failed(formData, result.errors);
  revalidatePath(`/editor/offers/${offerId}`);
  return succeeded("Offer published");
}

export async function unpublishOfferAction(offerId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const editor = await requireEditor("offers:publish");
  const result = await unpublishOffer(offerId, actorFor(editor));
  if (!result.ok) return failed(formData, result.errors);
  revalidatePath(`/editor/offers/${offerId}`);
  return succeeded("Offer unpublished");
}

export async function flagMatchAction(offerId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const editor = await requireEditor("catalog:edit");
  const result = await flagOfferMatchForReview(offerId, stringValue(formData, "matchReviewNote"), actorFor(editor));
  if (!result.ok) return failed(formData, result.errors);
  revalidatePath(`/editor/offers/${offerId}`);
  return succeeded("Match flagged for review");
}

export async function confirmMatchAction(offerId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const editor = await requireEditor("catalog:edit");
  const result = await confirmOfferMatch(offerId, actorFor(editor));
  if (!result.ok) return failed(formData, result.errors);
  revalidatePath(`/editor/offers/${offerId}`);
  return succeeded("Match confirmed");
}

export async function resolveReportAction(
  reportId: string,
  _state: FormState,
  formData: FormData,
): Promise<FormState> {
  const editor = await requireEditor("offers:publish");
  const result = await resolveOfferReport(
    reportId,
    { resolution: stringValue(formData, "resolution"), note: stringValue(formData, "note") },
    actorFor(editor),
  );
  if (!result.ok) return failed(formData, result.errors);
  revalidatePath("/editor/reports");
  revalidatePath(`/editor/offers/${result.offerId}`);
  revalidatePath(`/products/${result.productSlug}`);
  redirect("/editor/reports");
}
