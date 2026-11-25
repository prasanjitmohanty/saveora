import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { linkClass } from "../_components/styles";

export const metadata: Metadata = {
  title: "Contact and issue escalation",
  description: "How to report an offer inaccuracy or escalate an unresolved issue to the Saveora team.",
  alternates: { canonical: "/contact" },
};

export default async function ContactPage() {
  await connection();
  return (
    <article className="max-w-3xl">
      <h1 className="text-3xl font-bold tracking-tight">Contact and issue escalation</h1>
      <p className="mt-4">
        If you spot a wrong price, a dead link, an expired offer, or misleading promotion terms, the quickest route is
        to select <strong>Report an issue</strong> next to that retailer’s offer on the product page. No account is
        required.
      </p>

      <h2 className="mt-8 text-xl font-semibold">Review times</h2>
      <ul className="mt-2 list-disc space-y-2 pl-6">
        <li>
          <strong>High-risk reports</strong> (wrong price, misleading terms, or corroborated issues): we pause any
          savings claim immediately while checking and review within <strong>one UK business day</strong> (Monday to
          Friday, 09:00–17:00 UK time).
        </li>
        <li>
          <strong>Standard reports</strong> (single dead link or expired offer): reviewed within three UK business days;
          corroborated reports hide the offer immediately pending review.
        </li>
        <li>
          <strong>Stale offers</strong>: offers not revalidated within 24 hours automatically lose their Deal status and
          savings claims at all times, outside staffed hours too.
        </li>
      </ul>

      <h2 className="mt-8 text-xl font-semibold">Unresolved issues and escalations</h2>
      <p className="mt-2">
        If an issue hasn’t been resolved after reporting an offer, or you have a question about our disclosures,
        editorial standards, or retailer listings, email our UK editorial team during business hours at{" "}
        <a href="mailto:support@saveora.example" className={linkClass}>
          support@saveora.example
        </a>
        . Include the product page link and, if you have one, your report reference.
      </p>
      <p className="mt-4">
        <Link href="/affiliate-disclosure" className={linkClass}>
          Read our affiliate disclosure
        </Link>{" "}
        ·{" "}
        <Link href="/how-we-rank" className={linkClass}>
          How we rank Deals
        </Link>
      </p>
    </article>
  );
}
