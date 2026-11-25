import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { editorCan } from "@/modules/access";
import { listAuditHistory, productDisplayName, publicationStateLabels } from "@/modules/catalog";
import {
  adapterTypeLabels,
  feedModeLabels,
  feedSourceStatus,
  getFeedSource,
  importRunStatusLabels,
} from "@/modules/ingestion";
import { AuditHistory } from "../../_components/audit-history";
import { ConsoleHeader } from "../../_components/console-header";
import { DateTime } from "../../_components/date-time";
import { linkClass } from "../../_components/fields";
import { requireEditor } from "../../_lib/require-editor";
import { pauseFeedSourceAction, resumeFeedSourceAction } from "../actions";
import { FeedSourceControl } from "../feed-source-control";

type Props = { params: Promise<{ sourceKey: string }> };

const loadSource = cache(async (sourceKey: string) => {
  await requireEditor("ingestion:view");
  const source = await getFeedSource(sourceKey);
  if (!source) notFound();
  return source;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `Feed Source: ${(await loadSource((await params).sourceKey)).name}` };
}

const cell = "py-3 pr-4";
const numberCell = "py-3 pr-4 text-right tabular-nums";

export default async function FeedSourcePage({ params }: Props) {
  const editor = await requireEditor("ingestion:view");
  const source = await loadSource((await params).sourceKey);
  const history = source.auditEntityId ? await listAuditHistory("ingestion_source", source.auditEntityId) : [];
  const canOperate = editorCan(editor, "ingestion:operate");
  const canEditCatalog = editorCan(editor, "catalog:edit");

  const details: [term: string, value: React.ReactNode][] = [
    ["Key", <code key="key">{source.key}</code>],
    ["Adapter", adapterTypeLabels[source.adapterType]],
    ["Feed location", <code key="location">{source.location}</code>],
    ["Feed type", feedModeLabels[source.mode]],
    ["Mapped advertisers", source.retailerMappings],
    ["Mapped partner categories", source.categoryMappings],
    ["Imported Retailer Offers", `${source.offers.total} (${source.offers.published} published)`],
  ];

  return (
    <>
      <ConsoleHeader editor={editor} />
      <p>
        <Link href="/editor/ingestion" className={linkClass}>
          Back to Feed ingestion
        </Link>
      </p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">Feed Source: {source.name}</h1>

      <div className="mt-8 grid gap-6 md:grid-cols-2">
        <section aria-labelledby="status-heading" className="rounded border border-slate-300 p-4">
          <h2 id="status-heading" className="text-xl font-semibold">
            Status
          </h2>
          <p className="mt-2">
            Status: <strong>{feedSourceStatus(source)}</strong>
          </p>
          {source.paused && (
            <p className="mt-1 text-sm text-slate-700">
              Paused since <DateTime value={source.pausedAt} />. Scheduled Import Runs skip this source; shoppers
              still see its published offers.
            </p>
          )}
          {!source.enabled && (
            <p className="mt-1 text-sm text-slate-700">
              Import Runs never start for this source until it is enabled in the Feed Source configuration.
            </p>
          )}
          {canOperate &&
            (source.paused ? (
              <FeedSourceControl
                key="resume"
                action={resumeFeedSourceAction.bind(null, source.key)}
                label="Resume Feed Source"
                primary
              />
            ) : (
              <FeedSourceControl
                key="pause"
                action={pauseFeedSourceAction.bind(null, source.key)}
                label="Pause Feed Source"
                primary={false}
              />
            ))}
          <p className="mt-4 text-sm text-slate-700">
            To retry now, run <code>npm run ingest:run -- --source {source.key}</code>. Re-running is always safe:
            unchanged records change nothing.
          </p>
        </section>

        <section aria-labelledby="configuration-heading" className="rounded border border-slate-300 p-4">
          <h2 id="configuration-heading" className="text-xl font-semibold">
            Configuration
          </h2>
          <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2">
            {details.map(([term, value]) => (
              <div key={term} className="contents">
                <dt className="font-medium text-slate-700">{term}</dt>
                <dd className="break-words">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      <section aria-labelledby="runs-heading" className="mt-12">
        <h2 id="runs-heading" className="text-xl font-semibold">
          Recent Import Runs
        </h2>
        {source.recentRuns.length === 0 ? (
          <p className="mt-3 text-slate-700">This source hasn’t been run yet.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <caption className="sr-only">Recent Import Runs</caption>
              <thead>
                <tr className="border-b border-slate-300">
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Started
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Status
                  </th>
                  {["Records", "Created", "Updated", "Unchanged", "Rejected", "Not published", "Missing"].map(
                    (heading) => (
                      <th key={heading} scope="col" className="py-2 pr-4 text-right font-semibold">
                        {heading}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {source.recentRuns.map((run) => (
                  <tr key={run.id} className="border-b border-slate-200">
                    <th scope="row" className="py-3 pr-4 font-medium">
                      <Link href={`/editor/ingestion/${source.key}/runs/${run.id}`} className={linkClass}>
                        <DateTime value={run.startedAt} />
                      </Link>
                    </th>
                    <td className={cell}>{importRunStatusLabels[run.status]}</td>
                    <td className={numberCell}>{run.counts.records}</td>
                    <td className={numberCell}>{run.counts.created}</td>
                    <td className={numberCell}>{run.counts.updated}</td>
                    <td className={numberCell}>{run.counts.unchanged}</td>
                    <td className={numberCell}>{run.counts.rejected}</td>
                    <td className={numberCell}>{run.counts.held}</td>
                    <td className={numberCell}>{run.counts.missing}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="held-heading" className="mt-12">
        <h2 id="held-heading" className="text-xl font-semibold">
          Imported offers not published
        </h2>
        <p className="mt-1 text-sm text-slate-700">
          These Retailer Offers were stored but aren’t shown to shoppers. Fix the source data, the Feed Source
          configuration or the Product match; the next Import Run publishes them unless an editor unpublished them.
        </p>
        {source.heldOffers.length === 0 ? (
          <p className="mt-3 text-slate-700">Every imported offer from this source is published.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left align-top">
              <caption className="sr-only">Imported offers not published</caption>
              <thead>
                <tr className="border-b border-slate-300">
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Product
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Retailer
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Source record
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Publication state
                  </th>
                  <th scope="col" className="py-2 font-semibold">
                    Reasons
                  </th>
                </tr>
              </thead>
              <tbody>
                {source.heldOffers.map((offer) => (
                  <tr key={offer.offerId} className="border-b border-slate-200 align-top">
                    <th scope="row" className="py-3 pr-4 font-medium">
                      {canEditCatalog ? (
                        <Link href={`/editor/offers/${offer.offerId}`} className={linkClass}>
                          {productDisplayName(offer.product)}
                        </Link>
                      ) : (
                        productDisplayName(offer.product)
                      )}
                    </th>
                    <td className={cell}>{offer.retailerName}</td>
                    <td className={`${cell} break-all`}>{offer.externalId}</td>
                    <td className={cell}>{publicationStateLabels[offer.publicationState]}</td>
                    <td className="py-3">
                      <ul className="list-disc space-y-1 pl-5">
                        {offer.reasons.map((reason) => (
                          <li key={reason}>{reason}</li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <AuditHistory entries={history} />
    </>
  );
}
