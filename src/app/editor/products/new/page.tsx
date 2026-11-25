import type { Metadata } from "next";
import { listCategories } from "@/modules/catalog";
import { ConsoleHeader } from "../../_components/console-header";
import { ProductForm } from "../../_components/product-form";
import { requireEditor } from "../../_lib/require-editor";
import { createProductAction } from "../../console-actions";

export const metadata: Metadata = { title: "Create a Product" };

export default async function NewProductPage() {
  const editor = await requireEditor("catalog:edit");
  const categories = await listCategories();

  return (
    <>
      <ConsoleHeader editor={editor} />
      <h1 className="text-3xl font-bold tracking-tight">Create a Product</h1>
      <p className="mt-2 mb-6 max-w-2xl text-slate-700">
        A Product is one exact item or variant. If a Product with the same GTIN, or the same brand and MPN, already
        exists, add Retailer Offers to it instead. Products are never merged because their titles look alike.
      </p>
      <ProductForm
        action={createProductAction}
        categories={categories}
        defaults={{ brand: "", name: "", variantAttributes: "", gtin: "", mpn: "", categorySlug: "", bundleItems: "" }}
        submitLabel="Create Product"
      />
    </>
  );
}
