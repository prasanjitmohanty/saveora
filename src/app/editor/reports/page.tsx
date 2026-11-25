import type { Metadata } from "next";
import Link from "next/link";
import { formatMoney } from "@/lib/money";
import { editorCan } from "@/modules/access";
import {
  listOfferReportsForConsole,
  reportReasonLabels,
  reportResolutionLabels,
  reportRiskLabels,
  type ConsoleOfferReport,
} from "@/modules/catalog";
import { ConsoleHeader } from "../_components/console-header";
import { DateTime } from "../_components/date-time";
import { buttonClass, linkClass, secondaryButtonClass } from "../_components/fields";
import { requireEditor } from "../_lib/require-editor";
import { resolveReportAction } from "../console-actions";

export const metadata: Metadata = { title: "Shopper reports" };

export default async function EditorReportsPage() {
  const editor = await requireEditor("catalog:edit");
  const canPublish = editorCan(editor, "offers:publish");
  const { open, resolved } = await listOfferReportsForConsole();

  return (
    <>
      <ConsoleHeader editor={editor} />
      <h1 className="text-3xl font-bold tracking-tight">Shopper reports</h1>
      <p className="mt-2 text-slate-700">
        High-risk reports (wrong price, misleading terms, or corroborated issues) must be reviewed within one UK
        business day. Open reports pause savings claims; corroborated reports hide the offer until resolved.
      </p>

      <section aria-labelledby="open-reports-heading" className="mt-8">
        <h2 id="open-reports-heading" className="text-xl font-semibold">
          Open reports ({open.length})
        </h2>
        {open.length === 0 ? (
          <p className="mt-3 text-slate-700">No open shopper reports right now.</p>
        ) : (
          <ul className="mt-4 space-y-4">
            {open.map((report) => (
              <li key={report.id} className="rounded-lg border border-slate-300 p-4">
                <OpenReportCard report={report} canPublish={canPublish} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="resolved-reports-heading" className="mt-10">
        <h2 id="resolved-reports-heading" className="text-xl font-semibold">
          Recently resolved ({resolved.length})
        </h2>
        {resolved.length === 0 ? (
          <p className="mt-3 text-slate-700">No reports have been resolved yet.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">Recently resolved shopper reports</caption>
              <thead>
                <tr className="border-b border-slate-300">
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Offer
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Reason
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Outcome
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Resolved by
                  </th>
                  <th scope="col" className="py-2 font-semibold">
                    Resolved at
                  </th>
                </tr>
              </thead>
              <tbody>
                {resolved.map((report) => (
                  <tr key={report.id} className="border-b border-slate-200">
                    <th scope="row" className="py-3 pr-4 font-medium">
                      <Link href={`/editor/offers/${report.offerId}`} className={linkClass}>
                        {report.productName} ({report.retailerName})
                      </Link>
                    </th>
                    <td className="py-3 pr-4">{reportReasonLabels[report.reason]}</td>
                    <td className="py-3 pr-4">
                      {report.resolution ? reportResolutionLabels[report.resolution] : "Resolved"}
                      {report.resolutionNote && <p className="mt-1 text-slate-700">{report.resolutionNote}</p>}
                    </td>
                    <td className="py-3 pr-4">{report.resolvedByName ?? "—"}</td>
                    <td className="py-3">{report.resolvedAt ? <DateTime value={report.resolvedAt} /> : "—"}</td>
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

function OpenReportCard({ report, canPublish }: { report: ConsoleOfferReport; canPublish: boolean }) {
  const resolveAction = resolveReportAction.bind(null, report.id);
  return (
    <article aria-labelledby={`report-${report.id}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={`report-${report.id}`} className="text-lg font-semibold">
          {report.productName} — {report.retailerName} ({formatMoney(report.price)})
        </h3>
        <p className="flex flex-wrap gap-2 text-xs font-semibold">
          <span
            className={
              report.risk === "high"
                ? "rounded border border-red-800 bg-red-50 px-2 py-0.5 text-red-900"
                : "rounded border border-slate-500 bg-slate-100 px-2 py-0.5 text-slate-800"
            }
          >
            {reportRiskLabels[report.risk]}
          </span>
          {report.overdue && (
            <span className="rounded border border-red-800 bg-red-100 px-2 py-0.5 text-red-950">Overdue</span>
          )}
          {report.offerSuppressed && (
            <span className="rounded border border-amber-800 bg-amber-50 px-2 py-0.5 text-amber-950">
              Offer suppressed
            </span>
          )}
        </p>
      </div>

      <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1 text-sm">
        <dt className="font-medium text-slate-700">Reason</dt>
        <dd>{reportReasonLabels[report.reason]}</dd>
        {report.details && (
          <>
            <dt className="font-medium text-slate-700">Shopper details</dt>
            <dd>{report.details}</dd>
          </>
        )}
        <dt className="font-medium text-slate-700">Submitted</dt>
        <dd>
          <DateTime value={report.createdAt} />
        </dd>
        <dt className="font-medium text-slate-700">Review by</dt>
        <dd>
          <DateTime value={report.dueBy} />
        </dd>
      </dl>

      <p className="mt-3 flex flex-wrap gap-6 text-sm">
        <Link href={`/editor/offers/${report.offerId}`} className={linkClass}>
          Edit offer
        </Link>
        <Link href={`/products/${report.productSlug}`} className={linkClass}>
          View public product page
        </Link>
      </p>

      {canPublish && (
        <form action={resolveAction} className="mt-4 space-y-3 border-t border-slate-200 pt-4">
          <div>
            <label htmlFor={`note-${report.id}`} className="block text-sm font-medium text-slate-700">
              Resolution note (optional)
            </label>
            <input
              id={`note-${report.id}`}
              name="note"
              type="text"
              maxLength={500}
              className="mt-1 block w-full max-w-xl rounded border border-slate-400 px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="submit" name="resolution" value="revalidated" className={buttonClass}>
              Revalidate and keep live
            </button>
            <button type="submit" name="resolution" value="offer_unpublished" className={secondaryButtonClass}>
              Unpublish offer
            </button>
            <button type="submit" name="resolution" value="invalid_report" className={secondaryButtonClass}>
              Dismiss as invalid report
            </button>
          </div>
        </form>
      )}
    </article>
  );
}
