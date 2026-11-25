import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { formatMoney } from "@/lib/money";
import { getOfferForReport, reportReasonLabels, reportReasons } from "@/modules/catalog";
import { linkClass } from "../_components/styles";
import { ReportOfferForm } from "./report-form";

export const metadata: Metadata = {
  title: "Report an offer issue",
  description: "Report an inaccurate price, dead link, expired offer, or misleading terms without an account.",
  robots: { index: false, follow: false },
};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function ReportOfferPage({ searchParams }: Props) {
  await connection();
  const params = await searchParams;
  const rawOffer = params.offer;
  const offerId = typeof rawOffer === "string" ? rawOffer.trim() : "";
  const target = offerId ? await getOfferForReport(offerId) : null;

  if (!target) {
    return (
      <article className="max-w-2xl">
        <h1 className="text-3xl font-bold tracking-tight">Report an offer issue</h1>
        <p className="mt-4 text-slate-700">
          Choose “Report an issue” next to any retailer offer on a product page to let our editors know about a wrong
          price, dead link, expired offer, or misleading terms.
        </p>
        <p className="mt-4">
          <Link href="/contact" className={linkClass}>
            Need help with an unresolved issue? Contact us
          </Link>
        </p>
      </article>
    );
  }

  const reasons = reportReasons.map((value) => ({ value, label: reportReasonLabels[value] }));

  return (
    <article className="max-w-2xl">
      <h1 className="text-3xl font-bold tracking-tight">Report an offer issue</h1>
      <p className="mt-3 text-slate-700">
        You’re reporting{" "}
        <strong>
          {target.retailerName}’s offer for {target.productName}
        </strong>{" "}
        ({formatMoney(target.price)}). No account is required, and we don’t record your IP address or set cookies.
      </p>
      <ReportOfferForm offerId={target.offerId} productSlug={target.productSlug} reasons={reasons} />
    </article>
  );
}
