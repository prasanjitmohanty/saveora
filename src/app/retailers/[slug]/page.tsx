import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { getRetailer, searchDeals } from "@/modules/catalog";
import { DealResults } from "../../_components/deal-results";
import { DiscoveryFilters } from "../../_components/discovery-filters";
import { linkClass } from "../../_components/styles";
import { parseDiscoveryParams, type SearchParams } from "../../_lib/discovery-params";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<SearchParams> };

const loadRetailer = cache(async (slug: string) => {
  await connection();
  const retailer = await getRetailer(slug);
  if (!retailer) notFound();
  return retailer;
});

// The unfiltered page is the canonical, indexable one; filtered, sorted and paginated variants are noindex.
export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const retailer = await loadRetailer((await params).slug);
  const { isVariant } = parseDiscoveryParams(await searchParams, { allowQuery: false });
  return {
    title: `${retailer.name} Deals`,
    description: `Verified Deals from ${retailer.name}: current prices checked within 24 hours and savings evidenced by our own price history.`,
    alternates: { canonical: `/retailers/${retailer.slug}` },
    ...(isVariant ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function RetailerPage({ params, searchParams }: Props) {
  const retailer = await loadRetailer((await params).slug);
  const discovery = parseDiscoveryParams(await searchParams, { allowQuery: false });
  // The retailer is fixed by the page, never by a filter.
  discovery.form.retailer = "";
  const path = `/retailers/${retailer.slug}`;
  const result = await searchDeals({ ...discovery.search, retailerSlug: retailer.slug });

  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">{retailer.name}</h1>
      <p className="mt-2 text-slate-700">
        Current Deals from {retailer.name}. Every Deal’s price was checked in the last 24 hours, and its saving is
        measured against a price we observed ourselves or a comparison price an Editor evidenced.
      </p>
      <DiscoveryFilters path={path} params={discovery} />
      <DealResults
        path={path}
        params={discovery}
        result={result}
        emptyHeading={`No ${retailer.name} Deals right now`}
        emptyHint={
          <>
            Deals come and go as prices change.{" "}
            <Link href="/search" className={linkClass}>
              See all Deals
            </Link>{" "}
            or search for a product to compare its current prices.
          </>
        }
      />
    </>
  );
}
