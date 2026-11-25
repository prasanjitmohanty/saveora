"use client";

import { useActionState } from "react";
import type { FormState } from "../_lib/form-state";
import { ErrorSummary } from "./error-summary";
import { buttonClass, secondaryButtonClass, TextAreaField } from "./fields";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

function Notice({ state }: { state: FormState }) {
  return state.notice ? (
    <p role="status" className="mt-3 font-semibold">
      {state.notice}
    </p>
  ) : null;
}

/** Publish or unpublish button for a Retailer Offer, with any reasons it can't be published. */
export function PublicationControl({ action, label, primary }: { action: Action; label: string; primary: boolean }) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="mt-4">
      {state.errors && (
        <>
          <p className="mb-2 font-semibold">
            This offer can’t be published yet. Fix these problems in the offer details:
          </p>
          <ErrorSummary errors={state.errors} />
        </>
      )}
      <button type="submit" className={primary ? buttonClass : secondaryButtonClass} disabled={pending}>
        {label}
      </button>
      <Notice state={state} />
    </form>
  );
}

export function FlagMatchForm({ action }: { action: Action }) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form key={state.submission} action={formAction} noValidate className="mt-4">
      <ErrorSummary errors={state.errors} />
      <TextAreaField
        name="matchReviewNote"
        label="Why does this match need review?"
        hint="For example, the retailer’s listing shows a different colour or model number."
        rows={2}
        defaultValue={String(state.values?.matchReviewNote ?? "")}
        error={state.errors?.matchReviewNote}
      />
      <button type="submit" className={`${secondaryButtonClass} mt-4`} disabled={pending}>
        Flag match for review
      </button>
    </form>
  );
}

export function ConfirmMatchForm({ action }: { action: Action }) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="mt-4">
      <ErrorSummary errors={state.errors} />
      <button type="submit" className={secondaryButtonClass} disabled={pending}>
        Confirm match
      </button>
    </form>
  );
}
