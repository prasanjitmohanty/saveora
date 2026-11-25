import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { formatMoney } from "@/lib/money";
import {
  deliveryRegionLabels,
  describeComparisonEvidence,
  describeRegionalDelivery,
  getProductPage,
  productDisplayName,
  stockStatusLabels,
  variantAttributeEntries,
  variantSummary,
  type BundleItemView,
  type BundleSummary,
  type DeliveryRegion,
  type OfferPromotions,
  type RegionalOffer,
  type RetailerOfferView,
  type VerifiedSaving,
} from "@/modules/catalog";
import { listedName } from "../../_components/deal-list";
import { DeliveryDetails, VatBasisNote } from "../../_components/delivery";
import { NationForm } from "../../_components/nation-form";
import { CashbackDetails, CouponDetails, StatedTerms } from "../../_components/promotions";
import { dateTimeFormat, linkClass, typeLabelClass } from "../../_components/styles";
import { parseRegion, regionHref, type SearchParams } from "../../_lib/discovery-params";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<SearchParams> };

// Offers change independently of deploys, so read them per request.
const loadProductPage = cache(async (slug: string, region: DeliveryRegion | null) => {
  await connection();
  const page = await getProductPage(slug, { region: region ?? undefined });
  if (!page) notFound();
  return page;
});

// A Product page is indexable while it has Retailer Offers to compare; without any it isn't informative.
// A chosen delivery nation is a query-string variant of the canonical page, so it isn't indexed.
export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const region = parseRegion(await searchParams);
  const { product, offers } = await loadProductPage((await params).slug, region);
  const name = productDisplayName(product);
  const variant = variantSummary(product);
  return {
    title: variant ? `${name} – ${variant}` : name,
    description: `Compare current prices and availability for ${name} from UK retailers.`,
    alternates: { canonical: `/products/${product.slug}` },
    ...(offers.length && !region ? {} : { robots: { index: false, follow: true } }),
  };
}

export default async function ProductPage({ params, searchParams }: Props) {
  const region = parseRegion(await searchParams);
  const { product, category, offers, bundleContents, includedInBundles } = await loadProductPage(
    (await params).slug,
    region,
  );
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
                <Link href={regionHref(`/categories/${crumb.slug}`, region)} className={linkClass}>
                  {crumb.name}
                </Link>
              </li>
            ))}
          </ol>
        </nav>
      )}
      <h1 className="text-3xl font-bold tracking-tight">{productDisplayName(product)}</h1>
      {bundleContents && (
        <p className="mt-2">
          <span className={typeLabelClass}>Bundle</span>{" "}
          <span className="text-slate-700">Several items, or more than one of an item, bought together as one unit.</span>
        </p>
      )}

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

      {bundleContents && <BundleContents contents={bundleContents} region={region} />}

      <section aria-labelledby="offers-heading" className="mt-10">
        <h2 id="offers-heading" className="text-xl font-semibold">
          Retailer offers
        </h2>
        {offers.length === 0 ? (
          <p className="mt-3 text-slate-700">No retailer offers are currently available for this product.</p>
        ) : (
          <>
            <p className="mt-2 text-slate-700">
              Each retailer’s offer is listed separately, cheapest first
              {region && `, with offers that deliver to ${deliveryRegionLabels[region]} before the others`}. Only offers
              marked Deal have a verified saving; the others are shown at their current price. Delivery charges are shown
              separately from the item price. Whether a link earns us commission never changes the order.
            </p>
            <NationForm path={`/products/${product.slug}`} region={region} />
            <OffersTable offers={offers} region={region} />
          </>
        )}
      </section>

      {includedInBundles.length > 0 && <IncludedInBundles bundles={includedInBundles} region={region} />}
    </article>
  );
}

function contentsLine(item: BundleItemView): string {
  return `${item.quantity} × ${listedName(item.product)}`;
}

function BundleContents({ contents, region }: { contents: BundleItemView[]; region: DeliveryRegion | null }) {
  return (
    <section aria-labelledby="bundle-contents-heading" className="mt-6">
      <h2 id="bundle-contents-heading" className="text-xl font-semibold">
        Bundle contents
      </h2>
      <ul className="mt-3 list-disc space-y-1 pl-5">
        {contents.map((item) => (
          <li key={item.product.slug}>
            {item.quantity} ×{" "}
            <Link href={regionHref(`/products/${item.product.slug}`, region)} className={linkClass}>
              {listedName(item.product)}
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-slate-700">
        This Bundle’s offers are compared only with this Bundle’s own prices, never with the prices of its items bought
        separately.
      </p>
    </section>
  );
}

/** Bundles are separate offers: listed apart from this Product's own comparison, never merged into it. */
function IncludedInBundles({ bundles, region }: { bundles: BundleSummary[]; region: DeliveryRegion | null }) {
  return (
    <section aria-labelledby="bundles-heading" className="mt-10">
      <h2 id="bundles-heading" className="text-xl font-semibold">
        Bundles that include this product
      </h2>
      <p className="mt-2 text-slate-700">
        Each Bundle is a separate offer. Its price isn’t compared with this product’s price.
      </p>
      <ul className="mt-3 grid gap-4 sm:grid-cols-2">
        {bundles.map((bundle) => {
          const headingId = `bundle-${bundle.product.slug}`;
          return (
            <li key={bundle.product.slug} className="flex">
              <article aria-labelledby={headingId} className="w-full rounded-lg border border-slate-300 p-4">
                <p>
                  <span className={typeLabelClass}>Bundle</span>
                </p>
                <h3 id={headingId} className="mt-2 text-lg font-semibold">
                  <Link href={regionHref(`/products/${bundle.product.slug}`, region)} className={linkClass}>
                    {listedName(bundle.product)}
                  </Link>
                </h3>
                <p className="mt-1 text-sm">Includes {bundle.contents.map(contentsLine).join(", ")}</p>
                <p className="mt-2 font-semibold">
                  From {formatMoney(bundle.lowestPrice)}{" "}
                  <span className="font-normal text-slate-700">
                    ({bundle.offerCount === 1 ? "1 retailer offer" : `${bundle.offerCount} retailer offers`})
                  </span>
                </p>
              </article>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function OffersTable({ offers, region }: { offers: RetailerOfferView[]; region: DeliveryRegion | null }) {
  // Savings are only ever shown for Deals: other offers show their current price alone.
  const showSavings = offers.some((offer) => offer.pricing.isDeal);
  const showPromotions = offers.some(
    ({ promotions }) => promotions.coupon || promotions.cashback || promotions.statedTerms,
  );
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
            {showPromotions && (
              <th scope="col" className="py-2 pr-4 font-semibold">
                Promotions and terms
              </th>
            )}
            <th scope="col" className="py-2 pr-4 font-semibold">
              Availability
            </th>
            <th scope="col" className="py-2 pr-4 font-semibold">
              Delivery
            </th>
            {region && (
              <th scope="col" className="py-2 pr-4 font-semibold">
                Delivered to {deliveryRegionLabels[region]}
              </th>
            )}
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
              <td className="py-3 pr-4 text-right tabular-nums">
                <span className="text-lg font-semibold">{formatMoney(offer.price)}</span>
                <VatBasisNote vatBasis={offer.vatBasis} />
                {offer.promotions.coupon?.saving && (
                  <span className="block text-sm font-semibold">
                    {formatMoney(offer.promotions.coupon.saving.priceWithCode)} with code{" "}
                    {offer.promotions.coupon.terms.code}
                  </span>
                )}
              </td>
              {showSavings && (
                <td className="py-3 pr-4">
                  {offer.pricing.isDeal && offer.pricing.verifiedSaving && offer.pricing.lastVerifiedAt ? (
                    <DealDetails
                      saving={offer.pricing.verifiedSaving}
                      lastVerifiedAt={offer.pricing.lastVerifiedAt}
                      combined={offer.promotions.combinedSaving}
                    />
                  ) : (
                    <span className="text-sm text-slate-700">No verified saving – current price only</span>
                  )}
                </td>
              )}
              {showPromotions && (
                <td className="py-3 pr-4 align-top">
                  <PromotionDetails offer={offer} />
                </td>
              )}
              <td className="py-3 pr-4">{stockStatusLabels[offer.stockStatus]}</td>
              <td className="py-3 pr-4 align-top">
                {offer.regional && (
                  <p className="mb-2 text-sm font-semibold text-slate-900">{describeRegionalDelivery(offer.regional)}</p>
                )}
                <DeliveryDetails delivery={offer.delivery} id={`offer-${offer.id}`} />
              </td>
              {offer.regional && (
                <td className="py-3 pr-4 align-top">
                  <DeliveredTotal regional={offer.regional} />
                </td>
              )}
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

/** A delivered total only when the offer delivers to the chosen nation and the charge is known; never a guess. */
function DeliveredTotal({ regional }: { regional: RegionalOffer }) {
  const nation = deliveryRegionLabels[regional.region];
  const { deliveredTotal, deliveryCost } = regional;
  if (deliveredTotal && deliveryCost) {
    return (
      <div className="text-sm tabular-nums">
        <p className="text-base font-semibold">
          {formatMoney(deliveredTotal.total)} delivered to {nation}
        </p>
        <p className="text-slate-700">
          {formatMoney(deliveredTotal.itemPrice)} {deliveredTotal.code ? `with code ${deliveredTotal.code}` : "item"} +{" "}
          {deliveryCost.amountMinor === 0 ? "free delivery" : `${formatMoney(deliveryCost)} delivery`}
        </p>
      </div>
    );
  }
  const reason =
    regional.availability === "unavailable"
      ? `Doesn’t deliver to ${nation}`
      : regional.availability === "unknown"
        ? `No delivered total: delivery to ${nation} not confirmed`
        : "No delivered total: delivery charge not stated";
  return <p className="text-sm text-slate-700">{reason}</p>;
}

/** Each promotion component separately, with a text label for its type. */
function PromotionDetails({ offer }: { offer: RetailerOfferView }) {
  const { coupon, cashback, statedTerms } = offer.promotions;
  if (!coupon && !cashback && !statedTerms) return <span className="text-sm text-slate-700">None stated</span>;
  const id = `offer-${offer.id}`;
  return (
    <div className="space-y-2">
      {coupon && <CouponDetails coupon={coupon} id={id} />}
      {cashback && <CashbackDetails cashback={cashback} retailerName={offer.retailer.name} id={id} />}
      {statedTerms && <StatedTerms text={statedTerms} id={id} />}
    </div>
  );
}

function DealDetails({
  saving,
  lastVerifiedAt,
  combined,
}: {
  saving: VerifiedSaving;
  lastVerifiedAt: Date;
  combined: OfferPromotions["combinedSaving"];
}) {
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
      {combined && (
        <p className="font-semibold">
          With code {combined.code}: save {formatMoney(combined.amount)} ({combined.percent}%) against the comparison
          price
        </p>
      )}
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
