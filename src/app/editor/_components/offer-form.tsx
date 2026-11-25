"use client";

import { useActionState } from "react";
import type { OfferDraft } from "@/modules/catalog";
import type { FormState } from "../_lib/form-state";
import type { OfferFormOptions } from "../_lib/offer-form-options";
import { ErrorSummary } from "./error-summary";
import { buttonClass, RadioGroup, SelectField, TextAreaField, TextField } from "./fields";

type Props = {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  options: OfferFormOptions;
  defaults: OfferDraft;
  submitLabel: string;
};

export function OfferForm({ action, options, defaults, submitLabel }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  const errors = state.errors ?? {};
  const value = (name: Exclude<keyof OfferDraft, "delivery">) => {
    const submitted = state.values ? state.values[name === "retailerSlug" ? "retailer" : name] : undefined;
    return String(submitted ?? (state.values ? "" : defaults[name]));
  };
  // A nation's fields as submitted, or as stored when the form first loads.
  const nationValue = (fieldName: string, stored: string) =>
    state.values ? String(state.values[fieldName] ?? "") : stored;

  return (
    <form key={state.submission} action={formAction} noValidate>
      <ErrorSummary errors={state.errors} />
      {state.notice && (
        <p role="status" className="mb-6 rounded border-l-4 border-brand-700 bg-slate-50 p-4 font-semibold">
          {state.notice}
        </p>
      )}
      <SelectField
        name="retailer"
        label="Retailer"
        placeholder="Select the retailer"
        options={options.retailers}
        defaultValue={value("retailerSlug")}
        error={errors.retailer}
      />
      <TextField
        name="price"
        label="Price (£)"
        hint="The current item price as the retailer shows it, in pounds and pence, like 129.99. Delivery is recorded separately below."
        inputMode="decimal"
        className="mt-5 max-w-xs"
        defaultValue={value("price")}
        error={errors.price}
      />
      <SelectField
        name="vatBasis"
        label="VAT basis of the price"
        hint="Only choose Includes or Excludes VAT when the retailer states it. Shoppers see it next to the price."
        options={options.vatBases}
        defaultValue={value("vatBasis")}
        error={errors.vatBasis}
      />
      <SelectField
        name="stockStatus"
        label="Stock status"
        placeholder="Select the stock status"
        options={options.stockStatuses}
        defaultValue={value("stockStatus")}
        error={errors.stockStatus}
      />
      <TextField
        name="retailerUrl"
        label="Retailer product URL"
        hint="The https address of this product on the retailer’s approved website."
        type="url"
        spellCheck={false}
        defaultValue={value("retailerUrl")}
        error={errors.retailerUrl}
      />
      <fieldset
        id="delivery"
        tabIndex={-1}
        className="mt-8"
        aria-describedby={errors.delivery ? "delivery-hint delivery-error" : "delivery-hint"}
      >
        <legend className="text-lg font-semibold">Delivery by nation</legend>
        <p id="delivery-hint" className="mt-1 text-sm text-slate-700">
          For each UK nation, record what the retailer states. Choose Not known rather than guessing. Enter a delivery
          charge only where it delivers: 0.00 for free delivery, or leave it empty if the charge isn’t stated. Shoppers
          only see a delivered total where the charge is known.
        </p>
        {errors.delivery && (
          <p id="delivery-error" className="mt-1 font-semibold text-red-800">
            <span className="sr-only">Error: </span>
            {errors.delivery}
          </p>
        )}
        {options.nations.map((nation) => {
          const stored = defaults.delivery[nation.region];
          return (
            <fieldset key={nation.region} className="mt-4 rounded border border-slate-300 p-4">
              <legend className="px-1 font-semibold">{nation.label}</legend>
              <RadioGroup
                name={nation.availabilityName}
                legend={`Is this offer delivered to ${nation.label}?`}
                options={options.deliveryAvailabilities}
                defaultValue={nationValue(nation.availabilityName, stored.availability)}
                error={errors[nation.availabilityName]}
              />
              <TextField
                name={nation.costName}
                label={`Delivery charge to ${nation.label} (£)`}
                inputMode="decimal"
                className="mt-3 max-w-xs"
                defaultValue={nationValue(nation.costName, stored.cost)}
                error={errors[nation.costName]}
              />
            </fieldset>
          );
        })}
      </fieldset>
      <TextAreaField
        name="deliveryRestrictions"
        label="Delivery restrictions"
        hint="Any delivery limits as the retailer states them, e.g. a Highlands and islands surcharge. Shown to shoppers as stated."
        rows={2}
        defaultValue={value("deliveryRestrictions")}
        error={errors.deliveryRestrictions}
      />
      <TextAreaField
        name="purchaseConditions"
        label="Purchase conditions and promotion terms"
        hint="Any conditions shoppers must meet, and the terms of any promotion. Required when you enter a comparison price."
        defaultValue={value("purchaseConditions")}
        error={errors.purchaseConditions}
      />
      <TextAreaField
        name="sourceDetails"
        label="Offer source"
        hint="Who or where this offer came from, e.g. the retailer’s product page or a call with their team."
        rows={2}
        defaultValue={value("sourceDetails")}
        error={errors.sourceDetails}
      />
      <fieldset className="mt-8">
        <legend className="text-lg font-semibold">Expiry or recheck date</legend>
        <p className="mt-1 text-sm text-slate-700">Enter at least one. Dates are UK dates.</p>
        <div className="flex flex-wrap gap-x-8">
          <TextField
            name="expiresOn"
            label="Offer expires on"
            type="date"
            className="mt-3"
            defaultValue={value("expiresOn")}
            error={errors.expiresOn}
          />
          <TextField
            name="recheckOn"
            label="Recheck by"
            type="date"
            className="mt-3"
            defaultValue={value("recheckOn")}
            error={errors.recheckOn}
          />
        </div>
      </fieldset>
      <fieldset className="mt-8">
        <legend className="text-lg font-semibold">Comparison (“was”) price evidence (optional)</legend>
        <p className="mt-1 text-sm text-slate-700">
          Only enter a comparison price you can evidence. Without it, shoppers see the current price with no saving.
        </p>
        <TextField
          name="comparisonPrice"
          label="Comparison price (£)"
          inputMode="decimal"
          className="mt-3 max-w-xs"
          defaultValue={value("comparisonPrice")}
          error={errors.comparisonPrice}
        />
        <TextField
          name="comparisonPriceSource"
          label="Comparison price source"
          hint="Where the comparison price was observed, e.g. the retailer’s price history."
          defaultValue={value("comparisonPriceSource")}
          error={errors.comparisonPriceSource}
        />
        <TextField
          name="comparisonPriceObservedAt"
          label="Comparison price observed at"
          hint="UK date and time."
          type="datetime-local"
          className="mt-5 max-w-xs"
          defaultValue={value("comparisonPriceObservedAt")}
          error={errors.comparisonPriceObservedAt}
        />
      </fieldset>
      <fieldset className="mt-8">
        <legend className="text-lg font-semibold">Coupon Code (optional)</legend>
        <p className="mt-1 text-sm text-slate-700">
          A code shoppers enter at checkout. Its saving is shown only when every shopper can use it, its reduction is
          stated, and – if this price is already reduced – the source says it can be combined. Saving the offer records
          that you checked the code now.
        </p>
        <TextField
          name="couponCode"
          label="Coupon code"
          spellCheck={false}
          autoCapitalize="characters"
          className="mt-3 max-w-xs"
          defaultValue={value("couponCode")}
          error={errors.couponCode}
        />
        <TextField
          name="couponReduction"
          label="Reduction with the code"
          hint="An amount like 5.00 for £5 off, or a whole percentage like 10%. Leave empty if the source doesn’t state it."
          className="mt-5 max-w-xs"
          defaultValue={value("couponReduction")}
          error={errors.couponReduction}
        />
        <TextField
          name="couponMinimumSpend"
          label="Minimum spend (£)"
          inputMode="decimal"
          className="mt-5 max-w-xs"
          defaultValue={value("couponMinimumSpend")}
          error={errors.couponMinimumSpend}
        />
        <SelectField
          name="couponEligibility"
          label="Who can use the code"
          options={options.couponEligibility}
          defaultValue={value("couponEligibility")}
          error={errors.couponEligibility}
        />
        <TextField
          name="couponRestriction"
          label="Restriction"
          hint="Only when some shoppers can use it, e.g. New customers only, or App only."
          defaultValue={value("couponRestriction")}
          error={errors.couponRestriction}
        />
        <SelectField
          name="couponStackable"
          label="Can it be combined with the current price and other promotions?"
          options={options.couponStackable}
          defaultValue={value("couponStackable")}
          error={errors.couponStackable}
        />
        <TextAreaField
          name="couponTerms"
          label="Coupon terms"
          hint="Any other usage terms, e.g. one use per customer."
          rows={2}
          defaultValue={value("couponTerms")}
          error={errors.couponTerms}
        />
        <TextField
          name="couponExpiresOn"
          label="Code ends on"
          hint="UK date. An ended code is no longer shown to shoppers."
          type="date"
          className="mt-5 max-w-xs"
          defaultValue={value("couponExpiresOn")}
          error={errors.couponExpiresOn}
        />
        <TextField
          name="couponSource"
          label="Coupon source"
          hint="Where the code and its terms were stated, e.g. the retailer’s offers page."
          defaultValue={value("couponSource")}
          error={errors.couponSource}
        />
      </fieldset>
      <fieldset className="mt-8">
        <legend className="text-lg font-semibold">Retailer Cashback (optional)</legend>
        <p className="mt-1 text-sm text-slate-700">
          Money the retailer pays back after purchase. It is shown apart from the price and never counted as a saving
          or towards a Deal. Cashback funded by anyone other than the retailer isn’t supported.
        </p>
        <TextField
          name="cashbackAmount"
          label="Cashback amount"
          hint="An amount like 20.00 or a whole percentage like 5%."
          className="mt-3 max-w-xs"
          defaultValue={value("cashbackAmount")}
          error={errors.cashbackAmount}
        />
        <TextAreaField
          name="cashbackEligibility"
          label="Who can claim"
          rows={2}
          defaultValue={value("cashbackEligibility")}
          error={errors.cashbackEligibility}
        />
        <TextAreaField
          name="cashbackRedemption"
          label="How to claim"
          hint="How and when shoppers claim it and are paid."
          rows={2}
          defaultValue={value("cashbackRedemption")}
          error={errors.cashbackRedemption}
        />
        <TextField
          name="cashbackExpiresOn"
          label="Cashback ends on"
          hint="UK date. Ended cashback is no longer shown to shoppers."
          type="date"
          className="mt-5 max-w-xs"
          defaultValue={value("cashbackExpiresOn")}
          error={errors.cashbackExpiresOn}
        />
        <TextField
          name="cashbackSource"
          label="Cashback source"
          hint="Where the cashback and its terms were stated."
          defaultValue={value("cashbackSource")}
          error={errors.cashbackSource}
        />
      </fieldset>
      <button type="submit" className={`${buttonClass} mt-8`} disabled={pending}>
        {submitLabel}
      </button>
    </form>
  );
}
