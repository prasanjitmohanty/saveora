import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { formatMoney } from "@/lib/money";
import {
  describeComparisonEvidence,
  describeDeliveryRegions,
  getProductPage,
  productDisplayName,
  stockStatusLabels,
  variantAttributeEntries,
  variantSummary,
  type RetailerOfferView,
  type VerifiedSaving,
} from "@/modules/catalog";
import { dateTimeFormat, linkClass } from "../../_components/styles";

type Props = { params: Promise<{ slug: string }> };

// Offers change independently of deploys, so read them per request.
const loadProductPage = cache(async (slug: string) => {
  await connection();
  const page = await getProductPage(slug);
  if (!page) notFound();
  return page;
});

// A Product page is indexable while it has Retailer Offers to compare; without any it isn't informative.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { product, offers } = await loadProductPage((await params).slug);
  const name = productDisplayName(product);
  const variant = variantSummary(product);
  return {
    title: variant ? `${name} – ${variant}` : name,
    description: `Compare current prices and availability for ${name} from UK retailers.`,
    alternates: { canonical: `/products/${product.slug}` },
    ...(offers.length ? {} : { robots: { index: false, follow: true } }),
  };
}

export default async function ProductPage({ params }: Props) {
  const { product, category, offers } = await loadProductPage((await params).slug);
  const details: [term: string, value: string][] = [["Brand", product.brand], ...variantAttributeEntries(product)];
  if (product.gtin) details.push(["GTIN", product.gtin]);
  if (product.mpn) details.push(["Manufacturer part number", product.mpn]);

  return (
    <article>
      {category && (
        <nav aria-label="Breadcrumb" className="mb-4">
          <ol className="flex flex-wrap gap-2 text-sm">
            <li>
              <Link href="/" className={linkClass}>
                Home
              </Link>
            </li>
            {[...(category.parent ? [category.parent] : []), category].map((crumb) => (
              <li key={crumb.slug}>
                <span aria-hidden="true">› </span>
                <Link href={`/categories/${crumb.slug}`} className={linkClass}>
                  {crumb.name}
                </Link>
              </li>
            ))}
          </ol>
        </nav>
      )}
      <h1 className="text-3xl font-bold tracking-tight">{productDisplayName(product)}</h1>

      <section aria-labelledby="product-details-heading" className="mt-6">
        <h2 id="product-details-heading" className="text-xl font-semibold">
          Product details
        </h2>
        <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2">
          {details.map(([term, value]) => (
            <div key={term} className="contents">
              <dt className="font-medium text-slate-700">{term}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="offers-heading" className="mt-10">
        <h2 id="offers-heading" className="text-xl font-semibold">
          Retailer offers
        </h2>
        {offers.length === 0 ? (
          <p className="mt-3 text-slate-700">No retailer offers are currently available for this product.</p>
        ) : (
          <>
            <p className="mt-2 text-slate-700">
              Each retailer’s offer is listed separately, cheapest first. Only offers marked Deal have a verified saving;
              the others are shown at their current price. Whether a link earns us commission never changes the order.
            </p>
            <OffersTable offers={offers} />
          </>
        )}
      </section>
    </article>
  );
}

function OffersTable({ offers }: { offers: RetailerOfferView[] }) {
  // Savings are only ever shown for Deals: other offers show their current price alone.
  const showSavings = offers.some((offer) => offer.pricing.isDeal);
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">Retailer offers</caption>
        <thead>
          <tr className="border-b border-slate-300">
            <th scope="col" className="py-2 pr-4 font-semibold">
              Retailer
            </th>
            <th scope="col" className="py-2 pr-4 text-right font-semibold">
              Price
            </th>
            {showSavings && (
              <th scope="col" className="py-2 pr-4 font-semibold">
                Verified saving
              </th>
            )}
            <th scope="col" className="py-2 pr-4 font-semibold">
              Availability
            </th>
            <th scope="col" className="py-2 pr-4 font-semibold">
              Last checked
            </th>
            <th scope="col" className="py-2 font-semibold">
              Retailer link
            </th>
          </tr>
        </thead>
        <tbody>
          {offers.map((offer) => (
            <tr key={offer.id} className="border-b border-slate-200">
              <th scope="row" className="py-3 pr-4 font-medium">
                {offer.retailer.name}
              </th>
              <td className="py-3 pr-4 text-right text-lg font-semibold tabular-nums">{formatMoney(offer.price)}</td>
              {showSavings && (
                <td className="py-3 pr-4">
                  {offer.pricing.isDeal && offer.pricing.verifiedSaving && offer.pricing.lastVerifiedAt ? (
                    <DealDetails saving={offer.pricing.verifiedSaving} lastVerifiedAt={offer.pricing.lastVerifiedAt} />
                  ) : (
                    <span className="text-sm text-slate-700">No verified saving – current price only</span>
                  )}
                </td>
              )}
              <td className="py-3 pr-4">
                {stockStatusLabels[offer.stockStatus]}
                <span className="block text-sm text-slate-700">{describeDeliveryRegions(offer.deliveryRegions)}</span>
              </td>
              <td className="py-3 pr-4 text-slate-700">
                <time dateTime={offer.lastCheckedAt.toISOString()}>{dateTimeFormat.format(offer.lastCheckedAt)}</time>
              </td>
              <td className="py-3">
                <RetailerLinkCell offer={offer} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DealDetails({ saving, lastVerifiedAt }: { saving: VerifiedSaving; lastVerifiedAt: Date }) {
  return (
    <div className="space-y-1 text-sm">
      <p>
        <span className="inline-block rounded border border-emerald-800 bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-900">
          Deal
        </span>
      </p>
      <p className="text-base font-semibold text-emerald-900">
        Save {formatMoney(saving.amount)} ({saving.percent}%)
      </p>
      <p>Comparison price {formatMoney(saving.comparisonPrice)}</p>
      <p className="text-slate-700">{describeComparisonEvidence(saving.evidence)}</p>
      <p className="text-slate-700">
        Current price verified{" "}
        <time dateTime={lastVerifiedAt.toISOString()}>{dateTimeFormat.format(lastVerifiedAt)}</time>
      </p>
    </div>
  );
}

/**
 * Where to buy. Affiliate Links are `rel="sponsored"`; Direct Retailer Links
 * say they earn no commission. Both open in the same tab.
 */
function RetailerLinkCell({ offer }: { offer: RetailerOfferView }) {
  if (!offer.link) return <span className="text-slate-700">No link available</span>;
  return (
    <div className="space-y-1">
      <a
        href={offer.link.url}
        rel={offer.link.affiliate ? "sponsored noopener" : "noopener"}
        className={`${linkClass} inline-flex min-h-11 items-center`}
      >
        View at {offer.retailer.name}
      </a>
      <p className="text-sm text-slate-700">
        {offer.link.affiliate
          ? "Affiliate link – we may earn commission"
          : "Direct retailer link – we don’t earn commission"}
      </p>
    </div>
  );
}
