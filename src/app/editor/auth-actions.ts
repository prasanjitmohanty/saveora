"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  completeTotpEnrolment,
  describeTotpUri,
  getEditorAccess,
  signInWithPassword,
  signOut,
  startTotpEnrolment,
  verifySignInCode,
  type CodeResult,
  type TotpEnrolment,
} from "@/modules/access";
import { failed, stringValue, type FormState } from "./_lib/form-state";

export async function signInAction(_state: FormState, formData: FormData): Promise<FormState> {
  const email = stringValue(formData, "email").trim();
  const password = stringValue(formData, "password");
  const errors: Record<string, string> = {};
  if (!email) errors.email = "Enter your email address";
  if (!password) errors.password = "Enter your password";
  if (Object.keys(errors).length) return withoutPassword(failed(formData, errors));

  const result = await signInWithPassword(await headers(), email, password);
  if (result.outcome === "invalid_credentials") {
    return withoutPassword(failed(formData, { email: "The email address or password is incorrect" }));
  }
  redirect(result.outcome === "verification_required" ? "/editor/sign-in/verify" : "/editor/two-factor");
}

function codeError(result: Exclude<CodeResult, { ok: true }>): string {
  switch (result.reason) {
    case "invalid_code":
      return "The code is incorrect or has expired. Enter the current code from your authenticator app";
    case "locked":
      return "Too many incorrect codes. Wait 15 minutes, then sign in again";
    case "expired":
      return "Your sign-in has expired. Sign in again";
  }
}

export async function verifySignInAction(_state: FormState, formData: FormData): Promise<FormState> {
  const code = stringValue(formData, "code").trim();
  if (!/^\d{6}$/.test(code.replace(/\s/g, ""))) {
    return failed(formData, { code: "Enter the 6-digit code from your authenticator app" });
  }
  const result = await verifySignInCode(await headers(), code);
  if (!result.ok) return failed(formData, { code: codeError(result) });
  redirect("/editor");
}

export type EnrolmentState = FormState & { enrolment?: TotpEnrolment };

/**
 * Two-step authenticator enrolment: confirm the password to generate a key,
 * then confirm a code from the app. The key travels in a hidden field between
 * steps so the flow also works without client-side JavaScript.
 */
export async function enrolAction(state: EnrolmentState, formData: FormData): Promise<EnrolmentState> {
  const access = await getEditorAccess(await headers());
  if (access.status === "signed_out") redirect("/editor/sign-in");
  if (access.status === "signed_in") redirect("/editor");

  if (formData.has("password")) {
    const password = stringValue(formData, "password");
    if (!password) return { ...failed(formData, { password: "Enter your password" }), values: {} };
    const result = await startTotpEnrolment(await headers(), password);
    if (!result.ok) return { ...failed(formData, { password: "The password is incorrect" }), values: {} };
    return { enrolment: result.enrolment, submission: Date.now() };
  }

  const enrolment = await describeTotpUri(stringValue(formData, "uri"));
  if (!enrolment) return { errors: { password: "Start again by confirming your password" }, submission: Date.now() };
  const code = stringValue(formData, "code").trim();
  if (!/^\d{6}$/.test(code.replace(/\s/g, ""))) {
    return { ...failed(formData, { code: "Enter the 6-digit code from your authenticator app" }), enrolment };
  }
  const result = await completeTotpEnrolment(await headers(), code);
  if (!result.ok) return { ...failed(formData, { code: codeError(result) }), enrolment };
  redirect("/editor");
}

export async function signOutAction(): Promise<void> {
  await signOut(await headers());
  redirect("/editor/sign-in");
}

function withoutPassword(state: FormState): FormState {
  if (!state.values) return state;
  const values = { ...state.values };
  delete values.password;
  return { ...state, values };
}
