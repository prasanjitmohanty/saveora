import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { listRetailers, searchDeals } from "@/modules/catalog";
import { DealResults } from "../_components/deal-results";
import { DiscoveryFilters } from "../_components/discovery-filters";
import { SearchForm } from "../_components/search-form";
import { linkClass } from "../_components/styles";
import { parseDiscoveryParams, type SearchParams } from "../_lib/discovery-params";

type Props = { searchParams: Promise<SearchParams> };

function heading(query: string): string {
  return query ? `Deals matching “${query}”` : "All Deals";
}

// Search results (and every filtered or paginated variant) are for shoppers, not search engines.
export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { form } = parseDiscoveryParams(await searchParams, { allowQuery: true });
  return { title: heading(form.q), robots: { index: false, follow: true } };
}

export default async function SearchPage({ searchParams }: Props) {
  await connection();
  const params = parseDiscoveryParams(await searchParams, { allowQuery: true });
  const [result, retailers] = await Promise.all([searchDeals(params.search), listRetailers()]);

  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">{heading(params.form.q)}</h1>
      <div className="mt-4">
        <SearchForm defaultValue={params.form.q} region={params.form.region} />
      </div>
      <DiscoveryFilters
        path="/search"
        params={params}
        retailers={retailers.map(({ slug, name }) => ({ slug, name }))}
      />
      <DealResults
        path="/search"
        params={params}
        result={result}
        emptyHeading={params.form.q ? "No Deals match your search" : "No Deals match these filters"}
        emptyHint={
          <>
            Try fewer or different words, check the spelling, or search by barcode (GTIN) or model number. You can also{" "}
            <Link href="/#categories" className={linkClass}>
              browse Deals by category
            </Link>
            .
          </>
        }
      />
    </>
  );
}
