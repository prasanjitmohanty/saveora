import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getOfferForEditing, listAuditHistory, productDisplayName, publicationStateLabels } from "@/modules/catalog";
import { AuditHistory } from "../../_components/audit-history";
import { ConsoleHeader } from "../../_components/console-header";
import { DateTime } from "../../_components/date-time";
import { linkClass } from "../../_components/fields";
import { ConfirmMatchForm, FlagMatchForm, PublicationControl } from "../../_components/offer-controls";
import { OfferForm } from "../../_components/offer-form";
import { offerFormOptions } from "../../_lib/offer-form-options";
import { requireEditor } from "../../_lib/require-editor";
import {
  confirmMatchAction,
  flagMatchAction,
  publishOfferAction,
  unpublishOfferAction,
  updateOfferAction,
} from "../../console-actions";

type Props = { params: Promise<{ offerId: string }> };

const loadOffer = cache(async (offerId: string) => {
  await requireEditor("catalog:edit");
  const offer = await getOfferForEditing(offerId);
  if (!offer) notFound();
  return offer;
});

function offerTitle(offer: Awaited<ReturnType<typeof loadOffer>>): string {
  return `Retailer Offer from ${offer.retailerName} for ${productDisplayName(offer.product)}`;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: offerTitle(await loadOffer((await params).offerId)) };
}

export default async function EditOfferPage({ params }: Props) {
  const editor = await requireEditor("catalog:edit");
  const offer = await loadOffer((await params).offerId);
  const [options, history] = await Promise.all([offerFormOptions(), listAuditHistory("retailer_offer", offer.id)]);
  const published = offer.publicationState === "published";

  return (
    <>
      <ConsoleHeader editor={editor} />
      <h1 className="text-3xl font-bold tracking-tight">{offerTitle(offer)}</h1>
      <ul className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
        <li>
          <Link href={`/editor/products/${offer.product.id}`} className={linkClass}>
            Back to {productDisplayName(offer.product)}
          </Link>
        </li>
        <li>
          <Link href={`/products/${offer.product.slug}`} className={linkClass}>
            View public Product page
          </Link>
        </li>
      </ul>

      <div className="mt-8 grid gap-6 md:grid-cols-2">
        <section id="publication" aria-labelledby="publication-heading" className="rounded border border-slate-300 p-4">
          <h2 id="publication-heading" className="text-xl font-semibold">
            Publication
          </h2>
          <p className="mt-2">
            Status: <strong>{publicationStateLabels[offer.publicationState]}</strong>
          </p>
          <p className="mt-1 text-sm text-slate-700">
            {published ? "Shoppers can see this offer." : "Shoppers can’t see this offer."}
          </p>
          {published ? (
            <PublicationControl
              key="unpublish"
              action={unpublishOfferAction.bind(null, offer.id)}
              label="Unpublish offer"
              primary={false}
            />
          ) : (
            <PublicationControl
              key="publish"
              action={publishOfferAction.bind(null, offer.id)}
              label="Publish offer"
              primary
            />
          )}
        </section>

        <section aria-labelledby="match-heading" className="rounded border border-slate-300 p-4">
          <h2 id="match-heading" className="text-xl font-semibold">
            Product match
          </h2>
          <p className="mt-2">
            Status: <strong>{offer.needsMatchReview ? "Needs review" : "Confirmed"}</strong>
          </p>
          {offer.needsMatchReview ? (
            <>
              <p className="mt-1">Reason: {offer.matchReviewNote}</p>
              <p className="mt-1 text-sm text-slate-700">
                The offer stays a separate record and can’t be published until the match is confirmed.
              </p>
              <ConfirmMatchForm key="confirm" action={confirmMatchAction.bind(null, offer.id)} />
            </>
          ) : (
            <FlagMatchForm key="flag" action={flagMatchAction.bind(null, offer.id)} />
          )}
        </section>
      </div>

      <section aria-labelledby="offer-details-heading" className="mt-12">
        <h2 id="offer-details-heading" className="text-xl font-semibold">
          Offer details
        </h2>
        {offer.origin === "feed" ? (
          <div className="mt-1 mb-4 space-y-2 text-sm text-slate-700">
            <p>
              Imported from Feed Source <code>{offer.source}</code>
              {offer.sourceFetchedAt && (
                <>
                  , last confirmed by feed data fetched <DateTime value={offer.sourceFetchedAt} />
                </>
              )}
              . The next Import Run replaces these values with the feed’s; it won’t republish an offer you
              unpublish.
            </p>
            {offer.publicationHoldReasons.length > 0 && (
              <>
                <p className="font-semibold text-slate-900">The last Import Run couldn’t publish this offer:</p>
                <ul className="list-disc pl-5">
                  {offer.publicationHoldReasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
        ) : (
          <p className="mt-1 mb-4 text-sm text-slate-700">
            Manual Offer (source system: {offer.source}). Saving records that you checked the offer now.
          </p>
        )}
        <OfferForm
          action={updateOfferAction.bind(null, offer.id)}
          options={options}
          defaults={offer.draft}
          submitLabel="Save changes"
        />
      </section>

      <AuditHistory entries={history} />
    </>
  );
}
