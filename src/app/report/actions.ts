"use server";

import { revalidatePath } from "next/cache";
import { submitOfferReport, type FieldErrors, type ReportRisk } from "@/modules/catalog";

export type ReportFormState = {
  submitted?: {
    reportId: string;
    risk: ReportRisk;
    dueByIso: string;
    offerSuppressed: boolean;
    claimsPaused: boolean;
  };
  errors?: FieldErrors;
  values?: { reason: string; details: string };
};

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

export async function submitReportAction(
  offerId: string,
  productSlug: string,
  _state: ReportFormState,
  formData: FormData,
): Promise<ReportFormState> {
  const reason = field(formData, "reason");
  const details = field(formData, "details");
  const result = await submitOfferReport({ offerId, reason, details });
  if (!result.ok) {
    return { errors: result.errors, values: { reason, details } };
  }
  revalidatePath(`/products/${productSlug}`);
  revalidatePath("/editor/reports");
  return {
    submitted: {
      reportId: result.reportId,
      risk: result.risk,
      dueByIso: result.dueBy.toISOString(),
      offerSuppressed: result.offerSuppressed,
      claimsPaused: result.claimsPaused,
    },
  };
}
