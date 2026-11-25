import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Product not found" };

export default function ProductNotFound() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Product not found</h1>
      <p className="mt-2 text-slate-700">This product doesn’t exist or is no longer listed.</p>
      <p className="mt-6">
        <Link href="/" className="font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800">
          Browse products
        </Link>
      </p>
    </>
  );
}
