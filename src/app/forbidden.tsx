import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "You don’t have permission" };

export default function Forbidden() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">You don’t have permission to do this</h1>
      <p className="mt-2 text-slate-700">Your account doesn’t have the role needed. Ask a console administrator.</p>
      <p className="mt-6">
        <Link href="/" className="font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800">
          Go to the Saveora home page
        </Link>
      </p>
    </>
  );
}
