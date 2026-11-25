"use client";

import { useActionState } from "react";
import { ErrorSummary } from "../_components/error-summary";
import { buttonClass, inputClass, secondaryButtonClass } from "../_components/fields";
import type { FormState } from "../_lib/form-state";
import { resolveReportAction } from "../console-actions";

const initialState: FormState = {};

export function ResolveReportForm({ reportId }: { reportId: string }) {
  const action = resolveReportAction.bind(null, reportId);
  const [state, formAction, pending] = useActionState(action, initialState);
  const noteId = `note-${reportId}`;
  const noteError = state.errors?.note;

  return (
    <form action={formAction} className="mt-4 space-y-3 border-t border-slate-200 pt-4">
      <ErrorSummary errors={state.errors} />
      <div>
        <label htmlFor={noteId} className="block text-sm font-medium text-slate-700">
          Resolution note (optional)
        </label>
        {noteError && (
          <p id={`${noteId}-error`} className="mt-1 text-sm font-semibold text-red-800">
            <span className="sr-only">Error: </span>
            {noteError}
          </p>
        )}
        <input
          id={noteId}
          name="note"
          type="text"
          maxLength={500}
          defaultValue={state.values?.note ?? ""}
          aria-invalid={noteError ? true : undefined}
          aria-describedby={noteError ? `${noteId}-error` : undefined}
          className={`${inputClass} max-w-xl text-sm`}
        />
      </div>
      <div className="flex flex-wrap gap-3">
        <button type="submit" name="resolution" value="revalidated" disabled={pending} className={buttonClass}>
          Revalidate and keep live
        </button>
        <button type="submit" name="resolution" value="offer_unpublished" disabled={pending} className={secondaryButtonClass}>
          Unpublish offer
        </button>
        <button type="submit" name="resolution" value="invalid_report" disabled={pending} className={secondaryButtonClass}>
          Dismiss as invalid report
        </button>
      </div>
    </form>
  );
}
