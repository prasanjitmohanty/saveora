import type { Metadata } from "next";
import Link from "next/link";
import { formatMoney } from "@/lib/money";
import { editorCan } from "@/modules/access";
import { listAffiliatePrograms } from "@/modules/ingestion";
import { getOwnerReport } from "@/modules/reporting";
import { ConsoleHeader } from "../_components/console-header";
import { DateTime } from "../_components/date-time";
import { buttonClass, inputClass, linkClass, secondaryButtonClass } from "../_components/fields";
import { requireEditor } from "../_lib/require-editor";
import { CommissionImportForm } from "./import-form";

export const metadata: Metadata = { title: "Owner reporting" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const gbp = (amountMinor: number) => formatMoney({ amountMinor, currency: "GBP" });

export default async function OwnerReportingPage({ searchParams }: Props) {
  const editor = await requireEditor("reporting:view");
  const params = await searchParams;
  const from = typeof params.from === "string" ? params.from.trim() : "";
  const to = typeof params.to === "string" ? params.to.trim() : "";

  const [report, programs] = await Promise.all([
    getOwnerReport({ periodStart: from || undefined, periodEnd: to || undefined }),
    editorCan(editor, "commissions:import") ? listAffiliatePrograms() : Promise.resolve([]),
  ]);

  return (
    <>
      <ConsoleHeader editor={editor} />
      <h1 className="text-3xl font-bold tracking-tight">Owner reporting</h1>
      <p className="mt-2 max-w-3xl text-slate-700">
        Confirmed Affiliate Earnings include only network-approved commissions net of later reversals; pending
        commissions are shown separately and never counted as confirmed revenue. Outbound clicks are anonymous
        aggregates: no individual click guarantees a commission, and commission never affects public offer ranking.
      </p>

      <form method="get" action="/editor/reporting" className="mt-6 flex flex-wrap items-end gap-4">
        <div>
          <label htmlFor="period-from" className="block text-sm font-medium text-slate-900">
            From (UK date)
          </label>
          <input id="period-from" name="from" type="date" defaultValue={report.periodStart ?? ""} className={inputClass} />
        </div>
        <div>
          <label htmlFor="period-to" className="block text-sm font-medium text-slate-900">
            To (UK date)
          </label>
          <input id="period-to" name="to" type="date" defaultValue={report.periodEnd ?? ""} className={inputClass} />
        </div>
        <button type="submit" className={buttonClass}>
          Filter period
        </button>
        {(report.periodStart || report.periodEnd) && (
          <Link href="/editor/reporting" className={secondaryButtonClass}>
            Clear dates
          </Link>
        )}
      </form>

      <section aria-labelledby="earnings-heading" className="mt-8">
        <h2 id="earnings-heading" className="text-xl font-semibold">
          Affiliate Commissions and Confirmed Affiliate Earnings
        </h2>
        <dl className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            label="Confirmed Affiliate Earnings"
            value={gbp(report.earnings.confirmedEarningsMinor)}
            detail="Approved net of reversals (excludes pending)"
            highlight
          />
          <MetricCard
            label="Pending Affiliate Commissions"
            value={gbp(report.earnings.pendingMinor)}
            detail={`${report.earnings.pendingCount} pending — not counted as confirmed revenue`}
          />
          <MetricCard
            label="Approved commissions (gross)"
            value={gbp(report.earnings.approvedGrossMinor)}
            detail={`${report.earnings.approvedCount} currently approved`}
          />
          <MetricCard
            label="Reversed commissions"
            value={gbp(report.earnings.reversedMinor)}
            detail={`${report.earnings.reversedCount} reversed transactions`}
          />
        </dl>
      </section>

      <section aria-labelledby="clicks-heading" className="mt-10">
        <h2 id="clicks-heading" className="text-xl font-semibold">
          Qualified outbound clicks
        </h2>
        <dl className="mt-3 grid gap-4 sm:grid-cols-3">
          <MetricCard
            label="Affiliate Clicks"
            value={String(report.clicks.affiliateClicks)}
            detail="Validated redirects through approved affiliate links"
          />
          <MetricCard
            label="Direct Retailer Link clicks"
            value={String(report.clicks.directClicks)}
            detail="Validated redirects directly to retailers (no commission)"
          />
          <MetricCard
            label="Total qualified outbound clicks"
            value={String(report.clicks.totalClicks)}
            detail="Raw clicks (≤90 days) plus rolled-up daily counts"
          />
        </dl>
      </section>

      <section aria-labelledby="quality-heading" className="mt-10">
        <h2 id="quality-heading" className="text-xl font-semibold">
          Offer freshness, validity, and shopper reports
        </h2>
        <dl className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            label="Verified within 24 hours"
            value={report.freshness.freshPercent !== null ? `${report.freshness.freshPercent}%` : "N/A"}
            detail={`${report.freshness.freshOffers} of ${report.freshness.publishedOffers} live offers fresh`}
          />
          <MetricCard
            label="Stale or ended offers"
            value={`${report.freshness.staleOffers} stale · ${report.freshness.expiredOrSuppressedOffers} ended`}
            detail="Stale offers have no Deal status or savings claims"
          />
          <MetricCard
            label="Shopper reports"
            value={`${report.reports.openReports} open · ${report.reports.resolvedReports} resolved`}
            detail={`${report.reports.highRiskOpenReports} high-risk open (${report.reports.overdueHighRiskReports} overdue)`}
          />
          <MetricCard
            label="Invalid-report rate"
            value={
              report.reports.invalidReportRatePercent !== null ? `${report.reports.invalidReportRatePercent}%` : "N/A"
            }
            detail={`${report.reports.invalidReports} invalid of ${report.reports.resolvedReports} resolved (${report.reports.confirmedInvalidOffers} offers unpublished)`}
          />
        </dl>
      </section>

      <section aria-labelledby="breakdown-heading" className="mt-10">
        <h2 id="breakdown-heading" className="text-xl font-semibold">
          By retailer and affiliate program
        </h2>
        {report.byRetailerAndProgram.length === 0 ? (
          <p className="mt-3 text-slate-700">No outbound clicks or commission reports recorded for this period yet.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">Clicks and commissions by retailer and affiliate program</caption>
              <thead>
                <tr className="border-b border-slate-300">
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Retailer
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Program
                  </th>
                  <th scope="col" className="py-2 pr-4 text-right font-semibold">
                    Affiliate clicks
                  </th>
                  <th scope="col" className="py-2 pr-4 text-right font-semibold">
                    Direct clicks
                  </th>
                  <th scope="col" className="py-2 pr-4 text-right font-semibold">
                    Pending
                  </th>
                  <th scope="col" className="py-2 pr-4 text-right font-semibold">
                    Approved (gross)
                  </th>
                  <th scope="col" className="py-2 pr-4 text-right font-semibold">
                    Reversed
                  </th>
                  <th scope="col" className="py-2 text-right font-semibold">
                    Confirmed earnings
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.byRetailerAndProgram.map((row) => (
                  <tr key={`${row.retailerId}-${row.feedSourceKey ?? "direct"}`} className="border-b border-slate-200">
                    <th scope="row" className="py-2.5 pr-4 font-medium">
                      {row.retailerName}
                    </th>
                    <td className="py-2.5 pr-4">{row.programName}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{row.affiliateClicks}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{row.directClicks}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{gbp(row.earnings.pendingMinor)}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{gbp(row.earnings.approvedGrossMinor)}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{gbp(row.earnings.reversedMinor)}</td>
                    <td className="py-2.5 text-right font-semibold tabular-nums">
                      {gbp(row.earnings.confirmedEarningsMinor)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editorCan(editor, "commissions:import") && programs.length > 0 && (
        <section aria-labelledby="import-heading" className="mt-10 border-t border-slate-200 pt-8">
          <h2 id="import-heading" className="text-xl font-semibold">
            Import affiliate-network commission report
          </h2>
          <CommissionImportForm
            programs={programs.map((program) => ({ sourceKey: program.sourceKey, sourceName: program.sourceName }))}
          />
        </section>
      )}

      {report.recentImports.length > 0 && (
        <section aria-labelledby="imports-heading" className="mt-10">
          <h2 id="imports-heading" className="text-xl font-semibold">
            Recent commission report imports
          </h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">Recent commission report imports</caption>
              <thead>
                <tr className="border-b border-slate-300">
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Program
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Period
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Imported at
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Imported by
                  </th>
                  <th scope="col" className="py-2 font-semibold">
                    Result
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.recentImports.map((run) => (
                  <tr key={run.id} className="border-b border-slate-200">
                    <th scope="row" className="py-2.5 pr-4 font-medium">
                      {run.feedSourceKey}
                    </th>
                    <td className="py-2.5 pr-4">
                      {run.periodStart} to {run.periodEnd}
                    </td>
                    <td className="py-2.5 pr-4">
                      <DateTime value={run.importedAt} />
                    </td>
                    <td className="py-2.5 pr-4">{run.importedByName}</td>
                    <td className="py-2.5">
                      {run.createdCount} created, {run.updatedCount} updated, {run.unchangedCount} unchanged,{" "}
                      {run.rejectedCount} rejected
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <p className="mt-8 text-sm text-slate-700">
        Need to verify public ranking rules?{" "}
        <Link href="/how-we-rank" className={linkClass}>
          How we rank Deals
        </Link>
      </p>
    </>
  );
}

function MetricCard({
  label,
  value,
  detail,
  highlight = false,
}: {
  label: string;
  value: string;
  detail: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={
        highlight
          ? "rounded-lg border-2 border-emerald-800 bg-emerald-50 p-4"
          : "rounded-lg border border-slate-300 bg-white p-4"
      }
    >
      <dt className="text-sm font-medium text-slate-700">{label}</dt>
      <dd className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{value}</dd>
      <dd className="mt-1 text-xs text-slate-700">{detail}</dd>
    </div>
  );
}
