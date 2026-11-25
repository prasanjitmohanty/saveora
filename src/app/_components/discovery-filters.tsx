import Link from "next/link";
import { deliveryRegionLabels, deliveryRegions, type RetailerSummary } from "@/modules/catalog";
import { discoveryHref, minSavingOptions, sortLabels, sortOptions, type DiscoveryParams } from "../_lib/discovery-params";
import { buttonClass, inputClass, linkClass } from "./styles";

const availabilityLabels = { in_stock: "In stock", preorder: "Pre-order", out_of_stock: "Out of stock" } as const;

function Field({
  name,
  label,
  error,
  children,
}: {
  name: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={`filter-${name}`} className="block font-semibold">
        {label}
      </label>
      {children}
      {error && (
        <p id={`filter-${name}-error`} className="mt-1 text-sm font-semibold text-red-800">
          <span className="sr-only">Error: </span>
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Filters and sort as a GET form: submitting reloads the page with the state
 * in the URL (and back to page 1), so it works without JavaScript.
 */
export function DiscoveryFilters({
  path,
  params,
  retailers,
}: {
  path: string;
  params: DiscoveryParams;
  /** Retailer choices; omit on a retailer's own page. */
  retailers?: RetailerSummary[];
}) {
  const { form, errors } = params;
  const textInput = (name: "minPrice" | "maxPrice") => (
    <input
      id={`filter-${name}`}
      name={name}
      type="text"
      inputMode="decimal"
      defaultValue={form[name]}
      aria-invalid={errors[name] ? true : undefined}
      aria-describedby={errors[name] ? `filter-${name}-error` : undefined}
      className={inputClass}
    />
  );
  return (
    <form method="get" action={path} aria-label="Filter and sort Deals" className="mt-6 rounded-lg bg-slate-50 p-4">
      {form.q && <input type="hidden" name="q" value={form.q} />}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {retailers && (
          <Field name="retailer" label="Retailer">
            <select id="filter-retailer" name="retailer" defaultValue={form.retailer} className={inputClass}>
              <option value="">All retailers</option>
              {retailers.map((retailer) => (
                <option key={retailer.slug} value={retailer.slug}>
                  {retailer.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field name="minPrice" label="Minimum price (£)" error={errors.minPrice}>
          {textInput("minPrice")}
        </Field>
        <Field name="maxPrice" label="Maximum price (£)" error={errors.maxPrice}>
          {textInput("maxPrice")}
        </Field>
        <Field name="minSaving" label="Minimum verified saving">
          <select id="filter-minSaving" name="minSaving" defaultValue={form.minSaving} className={inputClass}>
            <option value="">Any Deal</option>
            {minSavingOptions.map((percent) => (
              <option key={percent} value={percent}>
                {percent}% or more
              </option>
            ))}
          </select>
        </Field>
        <Field name="availability" label="Availability">
          <select id="filter-availability" name="availability" defaultValue={form.availability} className={inputClass}>
            <option value="">Any availability</option>
            {Object.entries(availabilityLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field name="region" label="Delivers to">
          <select id="filter-region" name="region" defaultValue={form.region} className={inputClass}>
            <option value="">Anywhere in the UK</option>
            {deliveryRegions.map((region) => (
              <option key={region} value={region}>
                {deliveryRegionLabels[region]}
              </option>
            ))}
          </select>
        </Field>
        <Field name="sort" label="Sort by">
          <select id="filter-sort" name="sort" defaultValue={form.sort} className={inputClass}>
            {sortOptions(Boolean(form.q)).map((sort) => (
              <option key={sort} value={sort}>
                {sortLabels[sort]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <button type="submit" className={buttonClass}>
          Apply
        </button>
        <Link href={discoveryHref(path, { ...emptyForm, q: form.q })} className={`${linkClass} inline-flex min-h-11 items-center`}>
          Clear filters
        </Link>
      </div>
    </form>
  );
}

const emptyForm = { q: "", retailer: "", minPrice: "", maxPrice: "", minSaving: "", availability: "", region: "", sort: "" };
