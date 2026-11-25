import Link from "next/link";
import { formatMoney } from "@/lib/money";
import {
  deliveryRegionLabels,
  describeDeliveryCharges,
  describeDeliveryCoverage,
  describePromotionValue,
  describeRegionalDelivery,
  productDisplayName,
  stockStatusLabels,
  variantSummary,
  type DealListing,
  type DiscoveryProduct,
} from "@/modules/catalog";
import { listOfferLinks, type OfferLinkView } from "@/modules/clicks";
import { regionHref } from "../_lib/discovery-params";
import { AffiliateDisclosure } from "./affiliate-disclosure";
import { VatBasisNote } from "./delivery";
import { RetailerAction } from "./retailer-action";
import { dateTimeFormat, linkClass, typeLabelClass } from "./styles";

/** A Product's name with its variant, as listed, e.g. "Lumio Aero Wireless Headphones – Midnight Black". */
export function listedName(product: Pick<DiscoveryProduct, "brand" | "name" | "variantAttributes">): string {
  const variant = variantSummary(product);
  return variant ? `${productDisplayName(product)} – ${variant}` : productDisplayName(product);
}

/**
 * Qualifying Deals as a list of cards, after the Affiliate Disclosure, each
 * with its retailer action. Headings are level `headingLevel` (default 3).
 */
export async function DealList({ deals, headingLevel = 3 }: { deals: DealListing[]; headingLevel?: 2 | 3 }) {
  const links = await listOfferLinks(deals.map((deal) => deal.offerId));
  return (
    <>
      <AffiliateDisclosure id="deals-affiliate-disclosure" />
      <ul aria-label="Deals" className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {deals.map((deal) => (
          <li key={deal.offerId} className="flex">
            <DealCard deal={deal} link={links.get(deal.offerId)} headingLevel={headingLevel} />
          </li>
        ))}
      </ul>
    </>
  );
}

function DealCard({
  deal,
  link,
  headingLevel,
}: {
  deal: DealListing;
  link: OfferLinkView | undefined;
  headingLevel: 2 | 3;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const headingId = `deal-${deal.offerId}`;
  const saving = deal.verifiedSaving;
  const { coupon, cashback } = deal.promotions;
  // The chosen delivery nation travels with the shopper, in the URL only.
  const region = deal.regional?.region ?? null;
  return (
    <article aria-labelledby={headingId} className="flex w-full flex-col rounded-lg border border-slate-300 p-4">
      <Heading id={headingId} className="text-lg font-semibold leading-snug">
        <Link
          href={regionHref(`/products/${deal.product.slug}`, region)}
          className="text-brand-700 underline-offset-4 hover:text-brand-800 hover:underline"
        >
          {listedName(deal.product)}
        </Link>
      </Heading>
      <p className="mt-3 flex items-center gap-3">
        <span className="inline-block rounded border border-emerald-800 bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-900">
          Deal
        </span>
        {deal.bundleContents && <span className={typeLabelClass}>Bundle</span>}
        <span className="text-2xl font-bold tabular-nums">{formatMoney(deal.price)}</span>
      </p>
      <VatBasisNote vatBasis={deal.vatBasis} />
      <p className="mt-1 font-semibold text-emerald-900">
        Save {formatMoney(saving.amount)} ({saving.percent}%)
      </p>
      <p className="text-sm text-slate-700">Comparison price {formatMoney(saving.comparisonPrice)}</p>
      {deal.bundleContents && (
        <p className="mt-2 text-sm">
          Includes{" "}
          {deal.bundleContents.map((item) => `${item.quantity} × ${listedName(item.product)}`).join(", ")}
        </p>
      )}
      {(coupon || cashback) && (
        <ul className="mt-2 space-y-1 text-sm">
          {coupon && (
            <li>
              <span className="font-semibold">Coupon Code</span> <code className="font-mono font-semibold">{coupon.terms.code}</code>
              {coupon.saving
                ? `: ${formatMoney(coupon.saving.priceWithCode)} with the code`
                : ": terms apply; not counted as a saving"}
            </li>
          )}
          {cashback && (
            <li>
              <span className="font-semibold">Retailer Cashback</span>:{" "}
              {describePromotionValue(cashback.terms.amount, "back")}, paid after you buy
            </li>
          )}
        </ul>
      )}
      <dl className="mt-3 space-y-1 text-sm">
        <div>
          <dt className="sr-only">Retailer</dt>
          <dd>
            at{" "}
            <Link href={regionHref(`/retailers/${deal.retailer.slug}`, region)} className={linkClass}>
              {deal.retailer.name}
            </Link>
          </dd>
        </div>
        <div>
          <dt className="sr-only">Availability</dt>
          <dd>{stockStatusLabels[deal.stockStatus]}</dd>
        </div>
        <div>
          <dt className="sr-only">Delivery</dt>
          <dd>{describeDeliveryCoverage(deal.delivery)}</dd>
          {deal.regional ? (
            <dd className="font-semibold">{describeRegionalDelivery(deal.regional)}</dd>
          ) : (
            describeDeliveryCharges(deal.delivery).map((line) => <dd key={line}>{line}</dd>)
          )}
        </div>
        {deal.regional?.deliveredTotal && (
          <div>
            <dt className="sr-only">Delivered total</dt>
            <dd className="font-semibold tabular-nums">
              {formatMoney(deal.regional.deliveredTotal.total)} delivered to{" "}
              {deliveryRegionLabels[deal.regional.region]}
              {deal.regional.deliveredTotal.code && ` with code ${deal.regional.deliveredTotal.code}`}
            </dd>
          </div>
        )}
      </dl>
      <p className="mt-auto pt-3 text-sm text-slate-700">
        Price verified <time dateTime={deal.lastVerifiedAt.toISOString()}>{dateTimeFormat.format(deal.lastVerifiedAt)}</time>
      </p>
      <div className="mt-2">
        <RetailerAction retailerName={deal.retailer.name} link={link} />
      </div>
    </article>
  );
}

/** Products a query names exactly that have no Deal here: shown without prices, linking to the comparison. */
export function ProductMatches({ products }: { products: DiscoveryProduct[] }) {
  return (
    <section aria-labelledby="product-matches-heading" className="mt-8">
      <h2 id="product-matches-heading" className="text-xl font-semibold">
        Matching products
      </h2>
      <p className="mt-1 text-slate-700">These products match your search but aren’t listed as a Deal here.</p>
      <ul className="mt-4 space-y-3">
        {products.map((product) => {
          const name = listedName(product);
          const headingId = `product-match-${product.slug}`;
          return (
            <li key={product.slug}>
              <article aria-labelledby={headingId} className="rounded-lg border border-slate-300 p-4">
                <h3 id={headingId} className="text-lg font-semibold">
                  <Link
                    href={`/products/${product.slug}`}
                    className="text-brand-700 underline-offset-4 hover:text-brand-800 hover:underline"
                  >
                    {name}
                  </Link>
                </h3>
                <p className="mt-2">
                  <Link href={`/products/${product.slug}`} className={linkClass}>
                    Compare current prices<span className="sr-only"> for {productDisplayName(product)}</span>
                  </Link>
                </p>
              </article>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
