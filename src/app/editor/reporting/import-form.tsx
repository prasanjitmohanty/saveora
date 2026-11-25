"use client";

import { useActionState } from "react";
import { buttonClass, inputClass } from "../_components/fields";
import { importCommissionReportAction, type CommissionImportFormState } from "./actions";

export type ProgramOption = { sourceKey: string; sourceName: string };

const initialState: CommissionImportFormState = {};

export function CommissionImportForm({ programs }: { programs: ProgramOption[] }) {
  const [state, formAction, pending] = useActionState(importCommissionReportAction, initialState);

  return (
    <form action={formAction} className="mt-4 max-w-2xl space-y-4">
      {state.error && (
        <div role="alert" className="rounded border-2 border-red-700 bg-red-50 p-3 text-sm text-red-950">
          {state.error}
        </div>
      )}
      {state.imported && (
        <div role="status" className="rounded border border-emerald-800 bg-emerald-50 p-3 text-sm text-emerald-950">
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

      <div>
        <label htmlFor="commission-source" className="block text-sm font-medium text-slate-900">
          Affiliate program (Feed Source)
        </label>
        <select id="commission-source" name="sourceKey" className={inputClass} required>
          {programs.map((program) => (
            <option key={program.sourceKey} value={program.sourceKey}>
              {program.sourceName} ({program.sourceKey})
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="commission-report-json" className="block text-sm font-medium text-slate-900">
          Network commission report (JSON)
        </label>
        <p id="commission-report-hint" className="mt-1 text-sm text-slate-700">
          Format: <code className="font-mono text-xs">saveora-commission-report/v1</code>. Re-importing a report is
          idempotent; rows containing shopper-identity fields are rejected.
        </p>
        <textarea
          id="commission-report-json"
          name="reportJson"
          rows={6}
          required
          aria-describedby="commission-report-hint"
          className={`${inputClass} font-mono text-sm`}
        />
      </div>

      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Importing report…" : "Import commission report"}
      </button>
    </form>
  );
}
