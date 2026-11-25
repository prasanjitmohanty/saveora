import Link from "next/link";
import { discoveryHref, type DiscoveryForm } from "../_lib/discovery-params";

const linkBase = "inline-flex min-h-11 min-w-11 items-center justify-center rounded border-2 px-3 font-semibold";
const pageLinkClass = `${linkBase} border-slate-600 text-brand-700 hover:bg-slate-100`;
const currentPageClass = `${linkBase} border-brand-700 bg-brand-700 text-white hover:bg-brand-800`;

/** Numbered page links that keep the search, filters and sort. */
export function Pagination({
  path,
  form,
  page,
  pageCount,
}: {
  path: string;
  form: DiscoveryForm;
  page: number;
  pageCount: number;
}) {
  if (pageCount <= 1) return null;
  const pages = Array.from({ length: pageCount }, (_, index) => index + 1).filter(
    (number) => number === 1 || number === pageCount || Math.abs(number - page) <= 2,
  );
  return (
    <nav aria-label="Pagination" className="mt-8">
      <ul className="flex flex-wrap items-center gap-2">
        {page > 1 && (
          <li>
            <Link href={discoveryHref(path, form, page - 1)} className={pageLinkClass} rel="prev">
              Previous page
            </Link>
          </li>
        )}
        {pages.map((number, index) => (
          <li key={number} className="flex items-center gap-2">
            {index > 0 && number - pages[index - 1]! > 1 && <span aria-hidden="true">…</span>}
            <Link
              href={discoveryHref(path, form, number)}
              aria-label={`Page ${number}`}
              aria-current={number === page ? "page" : undefined}
              className={number === page ? currentPageClass : pageLinkClass}
            >
              {number}
            </Link>
          </li>
        ))}
        {page < pageCount && (
          <li>
            <Link href={discoveryHref(path, form, page + 1)} className={pageLinkClass} rel="next">
              Next page
            </Link>
          </li>
        )}
      </ul>
    </nav>
  );
}
