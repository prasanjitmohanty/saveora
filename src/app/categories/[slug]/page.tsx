import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { getCategory, listRetailers, searchDeals } from "@/modules/catalog";
import { DealResults } from "../../_components/deal-results";
import { DiscoveryFilters } from "../../_components/discovery-filters";
import { linkClass } from "../../_components/styles";
import { parseDiscoveryParams, type SearchParams } from "../../_lib/discovery-params";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<SearchParams> };

const loadCategory = cache(async (slug: string) => {
  await connection();
  const category = await getCategory(slug);
  if (!category) notFound();
  return category;
});

// The unfiltered page is the canonical, indexable one; filtered, sorted and paginated variants are noindex.
export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const category = await loadCategory((await params).slug);
  const { isVariant } = parseDiscoveryParams(await searchParams, { allowQuery: false });
  return {
    title: `${category.name} Deals`,
    description: `Verified ${category.name} Deals from UK retailers: current prices checked within 24 hours and savings evidenced by our own price history.`,
    alternates: { canonical: `/categories/${category.slug}` },
    ...(isVariant ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const category = await loadCategory((await params).slug);
  const discovery = parseDiscoveryParams(await searchParams, { allowQuery: false });
  const path = `/categories/${category.slug}`;
  const [result, retailers] = await Promise.all([
    searchDeals({ ...discovery.search, categorySlug: category.slug }),
    listRetailers(),
  ]);

  return (
    <>
      <nav aria-label="Breadcrumb">
        <ol className="flex flex-wrap gap-2 text-sm">
          <li>
            <Link href="/" className={linkClass}>
              Home
            </Link>
          </li>
          {category.parent && (
            <li>
              <span aria-hidden="true">› </span>
              <Link href={`/categories/${category.parent.slug}`} className={linkClass}>
                {category.parent.name}
              </Link>
            </li>
          )}
          <li>
            <span aria-hidden="true">› </span>
            <span aria-current="page">{category.name}</span>
          </li>
        </ol>
      </nav>
      <h1 className="mt-4 text-3xl font-bold tracking-tight">{category.name}</h1>
      <p className="mt-2 text-slate-700">
        {category.name} Deals from UK retailers. Every Deal’s price was checked in the last 24 hours, and its saving is
        measured against a price we observed ourselves or a comparison price an Editor evidenced.
      </p>
      {category.children.length > 0 && (
        <nav aria-label="Subcategories" className="mt-4">
          <ul className="flex flex-wrap gap-2">
            {category.children.map((child) => (
              <li key={child.slug}>
                <Link
                  href={`/categories/${child.slug}`}
                  className="inline-flex min-h-11 items-center rounded-full border-2 border-slate-600 px-4 font-medium text-brand-700 hover:bg-slate-100"
                >
                  {child.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <DiscoveryFilters path={path} params={discovery} retailers={retailers.map(({ slug, name }) => ({ slug, name }))} />
      <DealResults
        path={path}
        params={discovery}
        result={result}
        emptyHeading={`No ${category.name} Deals right now`}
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
