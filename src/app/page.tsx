import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { listCategoryTree, listRetailers, searchDeals } from "@/modules/catalog";
import { DealList } from "./_components/deal-list";
import { RankingNote } from "./_components/ranking-note";
import { SearchForm } from "./_components/search-form";
import { linkClass } from "./_components/styles";

export const metadata: Metadata = { alternates: { canonical: "/" } };

const FEED_SIZE = 6;

export default async function HomePage() {
  await connection();
  // The feed is the same for every shopper: no personalisation.
  const [feed, categories, retailers] = await Promise.all([
    searchDeals({ sort: "recommended", pageSize: FEED_SIZE }),
    listCategoryTree(),
    listRetailers(),
  ]);

  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Verified Deals from UK retailers</h1>
      <p className="mt-2 max-w-2xl text-slate-700">
        We only call an offer a Deal when its saving is measured against a price we observed ourselves, and its price was
        checked in the last 24 hours.
      </p>
      <div className="mt-6 max-w-2xl">
        <SearchForm prominent />
      </div>

      <nav aria-labelledby="categories-heading" id="categories" className="mt-10">
        <h2 id="categories-heading" className="text-xl font-semibold">
          Categories
        </h2>
        <ul className="mt-4 grid gap-6 sm:grid-cols-3">
          {categories.map((category) => (
            <li key={category.slug}>
              <Link href={`/categories/${category.slug}`} className={`${linkClass} text-lg`}>
                {category.name}
              </Link>
              {category.children.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {category.children.map((child) => (
                    <li key={child.slug}>
                      <Link href={`/categories/${child.slug}`} className={`${linkClass} inline-flex min-h-6 items-center`}>
                        {child.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </nav>

      <section aria-labelledby="feed-heading" className="mt-10">
        <h2 id="feed-heading" className="text-xl font-semibold">
          Recently verified Deals
        </h2>
        {feed.deals.length === 0 ? (
          <p className="mt-3 text-slate-700">
            There are no Deals right now. Search for a product above to compare its current prices.
          </p>
        ) : (
          <>
            <RankingNote sort={feed.sort} />
            <DealList deals={feed.deals} />
            <p className="mt-4">
              <Link href="/search" className={linkClass}>
                See all {feed.total} Deals
              </Link>
            </p>
          </>
        )}
      </section>

      <section aria-labelledby="retailers-heading" className="mt-10">
        <h2 id="retailers-heading" className="text-xl font-semibold">
          Retailers
        </h2>
        <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
          {retailers.map((retailer) => (
            <li key={retailer.slug}>
              <Link href={`/retailers/${retailer.slug}`} className={`${linkClass} inline-flex min-h-6 items-center`}>
                {retailer.name}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
