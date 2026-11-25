import { deliveryRegionLabels, deliveryRegions, type DeliveryRegion } from "@/modules/catalog";
import { buttonClass, fieldClass } from "./styles";

/**
 * The shopper's optional delivery nation, as a GET form: the choice goes into
 * the page's URL (`region`), so it works without JavaScript and needs no cookie.
 * We never infer it from the shopper's location or browser.
 */
export function NationForm({ path, region }: { path: string; region: DeliveryRegion | null }) {
  return (
    <form method="get" action={path} aria-label="Delivery nation" className="mt-4 rounded-lg bg-slate-50 p-4">
      <label htmlFor="delivery-nation" className="block font-semibold">
        Your delivery nation
      </label>
      <p id="delivery-nation-hint" className="mt-1 text-sm text-slate-700">
        Optional. Choose where you want delivery to see each offer’s delivery there and, when the charge is known, its
        delivered total. We don’t detect your location; your choice is kept only in this page’s web address.
      </p>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <select
          id="delivery-nation"
          name="region"
          defaultValue={region ?? ""}
          aria-describedby="delivery-nation-hint"
          className={`${fieldClass} sm:max-w-xs`}
        >
          <option value="">Not chosen</option>
          {deliveryRegions.map((nation) => (
            <option key={nation} value={nation}>
              {deliveryRegionLabels[nation]}
            </option>
          ))}
        </select>
        <button type="submit" className={buttonClass}>
          Show delivery
        </button>
      </div>
    </form>
  );
}
