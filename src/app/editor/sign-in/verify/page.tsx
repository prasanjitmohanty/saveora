import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getEditorAccess } from "../../_lib/require-editor";
import { VerifyForm } from "./verify-form";

export const metadata: Metadata = { title: "Enter your authentication code" };

export default async function VerifySignInPage() {
  const access = await getEditorAccess();
  if (access.status === "signed_in") redirect("/editor");

  return (
    <div className="max-w-xl">
      <h1 className="text-3xl font-bold tracking-tight">Enter your authentication code</h1>
      <p className="mt-2 text-slate-700">Open the authenticator app you set up for Saveora to get a code.</p>
      <VerifyForm />
    </div>
  );
}
