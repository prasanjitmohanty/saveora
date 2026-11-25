"use client";

import { useActionState } from "react";
import { ErrorSummary } from "../_components/error-summary";
import { SelectField, TextAreaField, buttonClass } from "../_components/fields";
import { importCommissionReportAction, type CommissionImportFormState } from "./actions";

export type ProgramOption = { sourceKey: string; sourceName: string };

const initialState: CommissionImportFormState = {};

export function CommissionImportForm({ programs }: { programs: ProgramOption[] }) {
  const [state, formAction, pending] = useActionState(importCommissionReportAction, initialState);

  return (
    <form action={formAction} noValidate className="mt-4 max-w-2xl">
      <ErrorSummary errors={state.errors} />
      {state.imported && (
        <div role="status" className="mb-4 rounded border border-emerald-800 bg-emerald-50 p-3 text-sm text-emerald-950">
          <p className="font-semibold">
            Imported {state.imported.feedSourceKey} ({state.imported.periodStart} to {state.imported.periodEnd}):{" "}
            {state.imported.counts.created} created, {state.imported.counts.updated} updated,{" "}
            {state.imported.counts.unchanged} unchanged, {state.imported.counts.rejected} rejected.
          </p>
          {state.imported.rejected.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {state.imported.rejected.map((item) => (
                <li key={`${item.position}-${item.transactionId ?? "row"}`}>
                  Row {item.position}
                  {item.transactionId ? ` (${item.transactionId})` : ""}: {item.reasons.join("; ")}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <SelectField
        name="sourceKey"
        label="Affiliate program (Feed Source)"
        options={programs.map((program) => ({
          value: program.sourceKey,
          label: `${program.sourceName} (${program.sourceKey})`,
        }))}
        defaultValue={state.values?.sourceKey ?? programs[0]?.sourceKey ?? ""}
        error={state.errors?.sourceKey}
        required
      />

      <TextAreaField
        name="reportJson"
        label="Network commission report (JSON)"
        hint={
          <>
            Format: <code className="font-mono text-xs">saveora-commission-report/v1</code>. Re-importing a report is
            idempotent; rows containing shopper-identity fields are rejected.
          </>
        }
        rows={6}
        defaultValue={state.values?.reportJson ?? ""}
        error={state.errors?.reportJson}
        required
      />

      <div className="mt-5">
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Importing report…" : "Import commission report"}
        </button>
      </div>
    </form>
  );
}
