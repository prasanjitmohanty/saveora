import {
  describeDeliveryCharges,
  describeDeliveryCoverage,
  vatBasisLabels,
  type OfferDelivery,
  type VatBasis,
} from "@/modules/catalog";

/** The price's VAT basis, only when the source stated it. */
export function VatBasisNote({ vatBasis, className = "" }: { vatBasis: VatBasis; className?: string }) {
  if (vatBasis === "not_stated") return null;
  return <span className={`block text-sm text-slate-700 ${className}`}>{vatBasisLabels[vatBasis]}</span>;
}

/**
 * Where an offer delivers and its known charges, separate from the item
 * price, with the source's own restriction text. Nothing unstated is implied.
 */
export function DeliveryDetails({ delivery, id }: { delivery: OfferDelivery; id: string }) {
  const charges = describeDeliveryCharges(delivery);
  const labelId = `${id}-delivery-restrictions`;
  return (
    <div className="space-y-1 text-sm">
      <p className="font-medium text-slate-900">{describeDeliveryCoverage(delivery)}</p>
      {charges.length > 0 && (
        <ul className="space-y-0.5">
          {charges.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {delivery.restrictions && (
        <div role="group" aria-labelledby={labelId} className="rounded border border-slate-400 p-2">
          <p id={labelId} className="font-bold text-slate-900">
            Retailer’s delivery restrictions
          </p>
          <p className="whitespace-pre-line">{delivery.restrictions}</p>
        </div>
      )}
    </div>
  );
}
