"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { CategoryOption, ProductDraft } from "@/modules/catalog";
import type { ProductFormState } from "../console-actions";
import { ErrorSummary } from "./error-summary";
import { buttonClass, linkClass, SelectField, TextAreaField, TextField } from "./fields";

type Props = {
  action: (state: ProductFormState, formData: FormData) => Promise<ProductFormState>;
  categories: CategoryOption[];
  defaults: ProductDraft;
  submitLabel: string;
};

export function ProductForm({ action, categories, defaults, submitLabel }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  const errors = state.errors ?? {};
  const value = (name: string, fallback: string) => String(state.values?.[name] ?? fallback);

  return (
    <form key={state.submission} action={formAction} noValidate>
      <ErrorSummary errors={state.errors} />
      {state.existingProduct && (
        <p className="mb-6 rounded border-l-4 border-brand-700 bg-slate-50 p-4">
          Retailer Offers for this item belong on the existing Product.{" "}
          <Link href={`/editor/products/${state.existingProduct.id}`} className={linkClass}>
            Go to {state.existingProduct.displayName}
          </Link>
        </p>
      )}
      {state.notice && (
        <p role="status" className="mb-6 rounded border-l-4 border-brand-700 bg-slate-50 p-4 font-semibold">
          {state.notice}
        </p>
      )}
      <TextField name="brand" label="Brand" defaultValue={value("brand", defaults.brand)} error={errors.brand} />
      <TextField
        name="name"
        label="Product name"
        hint="Without the brand or variant, e.g. Aero Wireless Headphones."
        defaultValue={value("name", defaults.name)}
        error={errors.name}
      />
      <TextAreaField
        name="variantAttributes"
        label="Variant attributes (optional)"
        hint="One per line, like Colour: Slate. Different variants are different Products."
        defaultValue={value("variantAttributes", defaults.variantAttributes)}
        error={errors.variantAttributes}
      />
      <TextField
        name="gtin"
        label="GTIN (barcode number, optional)"
        hint="8, 12, 13 or 14 digits. A Product is only matched to another by GTIN, or by brand and MPN."
        inputMode="numeric"
        spellCheck={false}
        className="mt-5 max-w-md"
        defaultValue={value("gtin", defaults.gtin)}
        error={errors.gtin}
      />
      <TextField
        name="mpn"
        label="Manufacturer part number (MPN, optional)"
        spellCheck={false}
        className="mt-5 max-w-md"
        defaultValue={value("mpn", defaults.mpn)}
        error={errors.mpn}
      />
      <SelectField
        name="category"
        label="Category"
        placeholder="Select a category"
        options={categories.map((category) => ({
          value: category.slug,
          label: category.name,
          group: category.parentName ?? category.name,
        }))}
        defaultValue={value("category", defaults.categorySlug)}
        error={errors.category}
      />
      <TextAreaField
        name="bundleItems"
        label="Bundle contents (optional)"
        hint="Only for a Bundle sold as one unit: one included Product per line, as a quantity and its GTIN, like 2 × 5012345678900. Its offers are compared only with this Bundle’s own prices."
        rows={3}
        spellCheck={false}
        defaultValue={value("bundleItems", defaults.bundleItems)}
        error={errors.bundleItems}
      />
      <button type="submit" className={`${buttonClass} mt-8`} disabled={pending}>
        {submitLabel}
      </button>
    </form>
  );
}
