import { auditActionLabels, auditFieldLabels, formatAuditValue, type AuditEntryView } from "@/modules/catalog";

const occurredAtFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "Europe/London",
});

const fieldOrder = Object.keys(auditFieldLabels);

/** Read-only, newest-first history of changes to a Product or Retailer Offer. */
export function AuditHistory({ entries }: { entries: AuditEntryView[] }) {
  return (
    <section aria-labelledby="audit-history-heading" className="mt-12">
      <h2 id="audit-history-heading" className="text-xl font-semibold">
        Audit history
      </h2>
      {entries.length === 0 ? (
        <p className="mt-3 text-slate-700">No changes have been recorded yet.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left align-top">
            <caption className="sr-only">Audit history</caption>
            <thead>
              <tr className="border-b border-slate-300">
                <th scope="col" className="py-2 pr-4 font-semibold">
                  When
                </th>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Editor
                </th>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Change
                </th>
                <th scope="col" className="py-2 font-semibold">
                  Details
                </th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id} className="border-b border-slate-200 align-top">
                  <th scope="row" className="py-3 pr-4 font-normal whitespace-nowrap">
                    <time dateTime={entry.occurredAt.toISOString()}>{occurredAtFormat.format(entry.occurredAt)}</time>
                  </th>
                  <td className="py-3 pr-4">{entry.actorName}</td>
                  <td className="py-3 pr-4 font-medium">{auditActionLabels[entry.action] ?? entry.action}</td>
                  <td className="py-3">
                    <ul className="space-y-1">
                      {Object.entries(entry.changes)
                        .sort(([a], [b]) => fieldOrder.indexOf(a) - fieldOrder.indexOf(b))
                        .map(([field, change]) => (
                          <li key={field} className="break-words">
                            {auditFieldLabels[field] ?? field}: {formatAuditValue(field, change.before)} →{" "}
                            {formatAuditValue(field, change.after)}
                          </li>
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
  );
}
