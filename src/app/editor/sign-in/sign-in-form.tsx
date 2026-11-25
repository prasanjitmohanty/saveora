"use client";

import { useActionState } from "react";
import { ErrorSummary } from "../_components/error-summary";
import { buttonClass, TextField } from "../_components/fields";
import { signInAction } from "../auth-actions";

export function SignInForm() {
  const [state, action, pending] = useActionState(signInAction, {});
  const values = state.values ?? {};

  return (
    <form key={state.submission} action={action} noValidate className="mt-6">
      <ErrorSummary errors={state.errors} />
      <TextField
        name="email"
        label="Email address"
        type="email"
        autoComplete="username"
        spellCheck={false}
        defaultValue={String(values.email ?? "")}
        error={state.errors?.email}
      />
      <TextField
        name="password"
        label="Password"
        type="password"
        autoComplete="current-password"
        error={state.errors?.password}
      />
      <button type="submit" className={`${buttonClass} mt-6`} disabled={pending}>
        Sign in
      </button>
    </form>
  );
}
