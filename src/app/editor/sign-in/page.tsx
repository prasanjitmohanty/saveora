import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getEditorAccess } from "../_lib/require-editor";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage() {
  const access = await getEditorAccess();
  if (access.status === "signed_in") redirect("/editor");
  if (access.status === "enrolment_required") redirect("/editor/two-factor");

  return (
    <div className="max-w-xl">
      <h1 className="text-3xl font-bold tracking-tight">Sign in to the editor console</h1>
      <p className="mt-2 text-slate-700">
        For Saveora editors only. You’ll also need the authenticator app you set up for your account.
      </p>
      <SignInForm />
    </div>
  );
}
