"use client";

import { useActionState } from "react";
import { ErrorSummary } from "../_components/error-summary";
import { buttonClass, TextField } from "../_components/fields";
import { enrolAction, type EnrolmentState } from "../auth-actions";

export function EnrolmentForm() {
  const [state, action, pending] = useActionState<EnrolmentState, FormData>(enrolAction, {});
  const { enrolment } = state;

  if (!enrolment) {
    return (
      <form key={state.submission} action={action} noValidate className="mt-6">
        <ErrorSummary errors={state.errors} />
        <h2 className="text-xl font-semibold">Step 1 of 2: confirm your password</h2>
        <TextField
          name="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          error={state.errors?.password}
        />
        <button type="submit" className={`${buttonClass} mt-6`} disabled={pending}>
          Create setup key
        </button>
      </form>
    );
  }

  return (
    <form key={state.submission} action={action} noValidate className="mt-6">
      <ErrorSummary errors={state.errors} />
      <h2 className="text-xl font-semibold">Step 2 of 2: add Saveora to your authenticator app</h2>
      <p className="mt-2">Scan the QR code with your authenticator app, or enter the setup key manually.</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- inline SVG data URI generated on the server */}
      <img
        src={`data:image/svg+xml;utf8,${encodeURIComponent(enrolment.qrCodeSvg)}`}
        alt="QR code containing your Saveora setup key"
        width={200}
        height={200}
        className="mt-4 border border-slate-300"
      />
      <TextField
        name="setupKey"
        label="Setup key"
        hint="Copy this key into your authenticator app if you can’t scan the QR code. It is time-based."
        readOnly
        spellCheck={false}
        defaultValue={enrolment.setupKey}
        className="mt-5 max-w-xl font-mono"
      />
      <input type="hidden" name="uri" value={enrolment.uri} />
      <TextField
        name="code"
        label="Authentication code"
        hint="Enter the 6-digit code your authenticator app now shows for Saveora."
        inputMode="numeric"
        autoComplete="one-time-code"
        spellCheck={false}
        className="mt-5 max-w-xs"
        error={state.errors?.code}
      />
      <button type="submit" className={`${buttonClass} mt-6`} disabled={pending}>
        Verify and continue
      </button>
    </form>
  );
}
