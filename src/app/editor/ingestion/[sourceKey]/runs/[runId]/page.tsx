import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getImportRun, importRunStatusLabels } from "@/modules/ingestion";
import { ConsoleHeader } from "../../../../_components/console-header";
import { DateTime } from "../../../../_components/date-time";
import { linkClass } from "../../../../_components/fields";
import { requireEditor } from "../../../../_lib/require-editor";

type Props = { params: Promise<{ sourceKey: string; runId: string }> };

const loadRun = cache(async (sourceKey: string, runId: string) => {
  await requireEditor("ingestion:view");
  const run = await getImportRun(sourceKey, runId);
  if (!run) notFound();
  return run;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { sourceKey, runId } = await params;
  return { title: `Import Run of ${(await loadRun(sourceKey, runId)).source.name}` };
}

export default async function ImportRunPage({ params }: Props) {
  const editor = await requireEditor("ingestion:view");
  const { sourceKey, runId } = await params;
  const run = await loadRun(sourceKey, runId);

  const details: [term: string, value: React.ReactNode][] = [
    ["Status", <strong key="status">{importRunStatusLabels[run.status]}</strong>],
    ["Started", <DateTime key="started" value={run.startedAt} />],
    ["Finished", <DateTime key="finished" value={run.finishedAt} fallback="Not finished" />],
    ["Feed fetched", <DateTime key="fetched" value={run.fetchedAt} fallback="Not fetched" />],
    ["Feed location", run.feedLocation ? <code key="location">{run.feedLocation}</code> : "Not fetched"],
    ["Feed content SHA-256", run.feedContentHash ? <code key="hash">{run.feedContentHash}</code> : "Not fetched"],
    ["Records in the feed", run.counts.records],
    ["Retailer Offers created", run.counts.created],
    ["Retailer Offers updated", run.counts.updated],
    ["Records unchanged", run.counts.unchanged],
    ["Records rejected", run.counts.rejected],
    ["Stored but not published", run.counts.held],
    ["Missing from the feed (marked out of stock)", run.counts.missing],
  ];

  return (
    <>
      <ConsoleHeader editor={editor} />
      <p>
        <Link href={`/editor/ingestion/${run.source.key}`} className={linkClass}>
          Back to {run.source.name}
        </Link>
      </p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">Import Run of {run.source.name}</h1>

      {run.failureReason && (
        <div role="alert" className="mt-6 rounded border-4 border-red-700 p-4">
          <h2 className="text-lg font-bold">This Import Run failed</h2>
          <p className="mt-1">{run.failureReason}</p>
          {run.counts.records === 0 && <p className="mt-1">Nothing was imported, so the catalog is unchanged.</p>}
        </div>
      )}

      <section aria-labelledby="summary-heading" className="mt-8">
        <h2 id="summary-heading" className="text-xl font-semibold">
          Summary
        </h2>
        <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2">
          {details.map(([term, value]) => (
            <div key={term} className="contents">
              <dt className="font-medium text-slate-700">{term}</dt>
              <dd className="break-all">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="rejections-heading" className="mt-12">
        <h2 id="rejections-heading" className="text-xl font-semibold">
          Rejected records
        </h2>
        <p className="mt-1 text-sm text-slate-700">
          Rejected records weren’t written at all. Other records in the run were imported normally.
        </p>
        {run.rejections.length === 0 ? (
          <p className="mt-3 text-slate-700">No records were rejected.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left align-top">
              <caption className="sr-only">Rejected records</caption>
              <thead>
                <tr className="border-b border-slate-300">
                  <th scope="col" className="py-2 pr-4 text-right font-semibold">
                    Position
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Source record
                  </th>
                  <th scope="col" className="py-2 font-semibold">
                    Reasons
                  </th>
                </tr>
              </thead>
              <tbody>
                {run.rejections.map((rejection) => (
                  <tr key={rejection.position} className="border-b border-slate-200 align-top">
                    <td className="py-3 pr-4 text-right tabular-nums">{rejection.position}</td>
                    <th scope="row" className="py-3 pr-4 font-medium break-all">
                      {rejection.recordId ?? "No record id"}
                    </th>
                    <td className="py-3">
                      <ul className="list-disc space-y-1 pl-5">
                        {rejection.reasons.map((reason) => (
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
    </>
  );
}
