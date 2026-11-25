import Link from "next/link";
import type { DealSearchResult } from "@/modules/catalog";
import { discoveryHref, type DiscoveryParams } from "../_lib/discovery-params";
import { DealList, ProductMatches } from "./deal-list";
import { Pagination } from "./pagination";
import { RankingNote } from "./ranking-note";
import { linkClass } from "./styles";

const clearedFilters = { retailer: "", minPrice: "", maxPrice: "", minSaving: "", availability: "", region: "" };

function countText({ total, page, pageSize, deals }: DealSearchResult): string {
  const noun = total === 1 ? "Deal" : "Deals";
  if (total <= pageSize) return `${total} ${noun}`;
  const from = (page - 1) * pageSize + 1;
  return `Showing ${from}–${from + deals.length - 1} of ${total} ${noun}`;
}

/** A page of Deals with its count, ordering note, empty state and pagination. */
export function DealResults({
  path,
  params,
  result,
  emptyHeading,
  emptyHint,
}: {
  path: string;
  params: DiscoveryParams;
  result: DealSearchResult;
  emptyHeading: string;
  emptyHint: React.ReactNode;
}) {
  const filtered = Object.entries(params.form).some(([key, value]) => key !== "q" && key !== "sort" && value);
  return (
    <>
      {result.productMatches.length > 0 && <ProductMatches products={result.productMatches} />}
      <section aria-labelledby="deals-heading" className="mt-8">
        <h2 id="deals-heading" className="sr-only">
          Deals
        </h2>
        {result.total === 0 ? (
          <div className="rounded-lg border border-slate-300 p-6">
            <h3 className="text-lg font-semibold">{emptyHeading}</h3>
            {filtered && (
              <p className="mt-2 text-slate-700">
                <Link href={discoveryHref(path, { ...params.form, ...clearedFilters })} className={linkClass}>
                  Clear the filters
                </Link>{" "}
                to see more Deals.
              </p>
            )}
            <p className="mt-2 text-slate-700">{emptyHint}</p>
          </div>
        ) : result.deals.length === 0 ? (
          <p className="text-slate-700">
            There are no Deals on this page.{" "}
            <Link href={discoveryHref(path, params.form)} className={linkClass}>
              Go to the first page
            </Link>
          </p>
        ) : (
          <>
            <p className="font-semibold">{countText(result)}</p>
            <RankingNote sort={result.sort} />
            <DealList deals={result.deals} />
            <Pagination path={path} form={params.form} page={result.page} pageCount={result.pageCount} />
          </>
        )}
      </section>
    </>
  );
}
