import { formatMoney } from "@/lib/money";
import {
  couponNotCountedLabels,
  describeCouponEligibility,
  describePromotionValue,
  formatLondonDate,
  stackabilityLabels,
  type CashbackView,
  type CouponAssessment,
} from "@/modules/catalog";
import { dateTimeFormat } from "./styles";

const boxClass = "space-y-1 rounded border border-slate-400 p-3 text-sm";
const labelClass = "font-bold text-slate-900";

/**
 * A Coupon Code with every term shoppers need before clicking through. Its
 * saving appears only when it counts; otherwise the reasons it doesn't.
 */
export function CouponDetails({ coupon, id }: { coupon: CouponAssessment; id: string }) {
  const { terms } = coupon;
  const labelId = `${id}-coupon`;
  return (
    <div role="group" aria-labelledby={labelId} className={boxClass}>
      <p id={labelId} className={labelClass}>
        Coupon Code
      </p>
      <p>
        Code{" "}
        <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-base font-semibold text-slate-900">
          {terms.code}
        </code>
      </p>
      <p>{terms.reduction ? `${describePromotionValue(terms.reduction, "off")} with the code` : "Reduction not stated"}</p>
      <ul className="list-disc space-y-0.5 pl-5">
        {terms.minimumSpendMinor !== null && (
          <li>Minimum spend {formatMoney({ amountMinor: terms.minimumSpendMinor, currency: "GBP" })}</li>
        )}
        <li>Who can use it: {describeCouponEligibility(terms.eligibility)}</li>
        <li>Can be combined with other offers: {stackabilityLabels[terms.stackable]}</li>
        {terms.expiresOn && <li>Ends {formatLondonDate(terms.expiresOn)}</li>}
        {terms.terms && <li>Terms: {terms.terms}</li>}
      </ul>
      {coupon.saving ? (
        <p className="font-semibold">
          Saves {formatMoney(coupon.saving.amount)} on this price: {formatMoney(coupon.saving.priceWithCode)} with the
          code
        </p>
      ) : (
        <div>
          <p className="font-semibold">Not counted as a saving:</p>
          <ul className="list-disc pl-5">
            {coupon.notCounted.map((reason) => (
              <li key={reason}>{couponNotCountedLabels[reason]}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-slate-700">
        Source: {terms.source}; checked{" "}
        <time dateTime={coupon.checkedAt.toISOString()}>{dateTimeFormat.format(coupon.checkedAt)}</time>
      </p>
    </div>
  );
}

/** Retailer Cashback: paid back by the retailer after purchase, never taken off the price. */
export function CashbackDetails({ cashback, retailerName, id }: { cashback: CashbackView; retailerName: string; id: string }) {
  const { terms } = cashback;
  const labelId = `${id}-cashback`;
  return (
    <div role="group" aria-labelledby={labelId} className={boxClass}>
      <p id={labelId} className={labelClass}>
        Retailer Cashback
      </p>
      <p className="font-semibold">
        {describePromotionValue(terms.amount, "back")} from {retailerName}
      </p>
      <p>Paid after you buy; not taken off the price.</p>
      <ul className="list-disc space-y-0.5 pl-5">
        <li>Who can claim: {terms.eligibility ?? "Not stated"}</li>
        <li>How to claim: {terms.redemption ?? "Not supplied by the source"}</li>
        {terms.expiresOn && <li>Ends {formatLondonDate(terms.expiresOn)}</li>}
      </ul>
      <p className="text-slate-700">
        Source: {terms.source}; checked{" "}
        <time dateTime={cashback.checkedAt.toISOString()}>{dateTimeFormat.format(cashback.checkedAt)}</time>
      </p>
    </div>
  );
}

/** Conditions or promotion text without structured terms: the source's words, never a saving. */
export function StatedTerms({ text, id }: { text: string; id: string }) {
  const labelId = `${id}-stated-terms`;
  return (
    <div role="group" aria-labelledby={labelId} className={boxClass}>
      <p id={labelId} className={labelClass}>
        Retailer’s stated terms
      </p>
      <p className="whitespace-pre-line">{text}</p>
      <p className="text-slate-700">As stated by the source; not checked by us or counted as a saving.</p>
    </div>
  );
}
