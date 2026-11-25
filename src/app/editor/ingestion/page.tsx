import type { Metadata } from "next";
import Link from "next/link";
import { feedSourceStatus, importRunStatusLabels, listFeedSources } from "@/modules/ingestion";
import { ConsoleHeader } from "../_components/console-header";
import { DateTime } from "../_components/date-time";
import { linkClass } from "../_components/fields";
import { requireEditor } from "../_lib/require-editor";

export const metadata: Metadata = { title: "Feed ingestion" };

export default async function FeedIngestionPage() {
  const editor = await requireEditor("ingestion:view");
  const sources = await listFeedSources();

  return (
    <>
      <ConsoleHeader editor={editor} />
      <h1 className="text-3xl font-bold tracking-tight">Feed ingestion</h1>
      <p className="mt-2 max-w-3xl text-slate-700">
        Feed Sources supply Retailer Offers. They are registered in configuration and imported by a scheduled job,
        separately from the website, so pausing a source stops its Import Runs without affecting shoppers.
      </p>

      <section aria-labelledby="sources-heading" className="mt-8">
        <h2 id="sources-heading" className="text-xl font-semibold">
          Feed Sources
        </h2>
        {sources.length === 0 ? (
          <p className="mt-3 text-slate-700">No Feed Sources are registered in configuration.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <caption className="sr-only">Feed Sources</caption>
              <thead>
                <tr className="border-b border-slate-300">
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Feed Source
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Status
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Last Import Run
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Started
                  </th>
                  <th scope="col" className="py-2 text-right font-semibold">
                    Rejected records
                  </th>
                </tr>
              </thead>
              <tbody>
                {sources.map((source) => (
                  <tr key={source.key} className="border-b border-slate-200">
                    <th scope="row" className="py-3 pr-4 font-medium">
                      <Link href={`/editor/ingestion/${source.key}`} className={linkClass}>
                        {source.name}
                      </Link>
                    </th>
                    <td className="py-3 pr-4">{feedSourceStatus(source)}</td>
                    <td className="py-3 pr-4">
                      {source.lastRun ? importRunStatusLabels[source.lastRun.status] : "Never run"}
                    </td>
                    <td className="py-3 pr-4">
                      <DateTime value={source.lastRun?.startedAt ?? null} fallback="Never run" />
                    </td>
                    <td className="py-3 text-right tabular-nums">{source.lastRun?.counts.rejected ?? 0}</td>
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
