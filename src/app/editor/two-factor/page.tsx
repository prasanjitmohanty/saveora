import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getEditorAccess } from "../_lib/require-editor";
import { SignOutButton } from "../_components/console-header";
import { EnrolmentForm } from "./enrolment-form";

export const metadata: Metadata = { title: "Set up your authenticator app" };

export default async function TwoFactorEnrolmentPage() {
  const access = await getEditorAccess();
  if (access.status === "signed_out") redirect("/editor/sign-in");
  if (access.status === "signed_in") redirect("/editor");

  return (
    <div className="max-w-2xl">
      <h1 className="text-3xl font-bold tracking-tight">Set up your authenticator app</h1>
      <p className="mt-2 text-slate-700">
        Signed in as {access.editor.email}. The editor console requires two-step verification. Set up an authenticator
        app before you continue.
      </p>
      <EnrolmentForm />
      <div className="mt-10 border-t border-slate-200 pt-6">
        <SignOutButton />
      </div>
    </div>
  );
}
