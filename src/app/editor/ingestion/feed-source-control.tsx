"use client";

import { useActionState } from "react";
import { ErrorSummary } from "../_components/error-summary";
import { buttonClass, secondaryButtonClass } from "../_components/fields";
import type { FormState } from "../_lib/form-state";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

/** Pause or resume button for a Feed Source. */
export function FeedSourceControl({ action, label, primary }: { action: Action; label: string; primary: boolean }) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="mt-4">
      <ErrorSummary errors={state.errors} />
      <button type="submit" className={primary ? buttonClass : secondaryButtonClass} disabled={pending}>
        {label}
      </button>
      {state.notice && (
        <p role="status" className="mt-3 font-semibold">
          {state.notice}
        </p>
      )}
    </form>
  );
}
