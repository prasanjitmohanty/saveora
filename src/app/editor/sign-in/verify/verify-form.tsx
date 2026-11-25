"use client";

import Link from "next/link";
import { useActionState } from "react";
import { ErrorSummary } from "../../_components/error-summary";
import { buttonClass, linkClass, TextField } from "../../_components/fields";
import { verifySignInAction } from "../../auth-actions";

export function VerifyForm() {
  const [state, action, pending] = useActionState(verifySignInAction, {});

  return (
    <form key={state.submission} action={action} noValidate className="mt-6">
      <ErrorSummary errors={state.errors} />
      <TextField
        name="code"
        label="Authentication code"
        hint="The 6-digit code shown in your authenticator app."
        inputMode="numeric"
        autoComplete="one-time-code"
        spellCheck={false}
        className="mt-5 max-w-xs"
        error={state.errors?.code}
      />
      <div className="mt-6 flex flex-wrap items-center gap-6">
        <button type="submit" className={buttonClass} disabled={pending}>
          Continue
        </button>
        <Link href="/editor/sign-in" className={linkClass}>
          Start sign-in again
        </Link>
      </div>
    </form>
  );
}
