"use server";

import { revalidatePath } from "next/cache";
import { importCommissionReport, type RejectedCommissionRow } from "@/modules/reporting";
import { actorFor } from "../_lib/actor";
import { failed, stringValue, type FormState } from "../_lib/form-state";
import { requireEditor } from "../_lib/require-editor";

export type CommissionImportFormState = FormState & {
  imported?: {
    feedSourceKey: string;
    periodStart: string;
    periodEnd: string;
    counts: { records: number; created: number; updated: number; unchanged: number; rejected: number };
    rejected: RejectedCommissionRow[];
  };
};

export async function importCommissionReportAction(
  _state: CommissionImportFormState,
  formData: FormData,
): Promise<CommissionImportFormState> {
  const editor = await requireEditor("commissions:import");
  const sourceKey = stringValue(formData, "sourceKey");
  const reportJson = stringValue(formData, "reportJson");
  const errors: Record<string, string> = {};
  if (!sourceKey.trim()) errors.sourceKey = "Select a Feed Source.";
  if (!reportJson.trim()) errors.reportJson = "Paste a commission report JSON payload.";
  if (Object.keys(errors).length) return failed(formData, errors);

  const result = await importCommissionReport({
    sourceKey,
    reportJson,
    actor: actorFor(editor),
  });
  if (!result.ok) return failed(formData, { reportJson: result.error });
  revalidatePath("/editor/reporting");
  return {
    imported: {
      feedSourceKey: result.feedSourceKey,
      periodStart: result.periodStart,
      periodEnd: result.periodEnd,
      counts: result.counts,
      rejected: result.rejected,
    },
  };
}
