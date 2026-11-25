import type { Metadata } from "next";
import Link from "next/link";
import { editorCan } from "@/modules/access";
import { listProductsForConsole, productDisplayName, variantSummary } from "@/modules/catalog";
import { ConsoleHeader } from "./_components/console-header";
import { linkClass } from "./_components/fields";
import { requireEditor } from "./_lib/require-editor";

export const metadata: Metadata = { title: "Console home" };

export default async function ConsoleHomePage() {
  const editor = await requireEditor("console:view");
  const canEditCatalog = editorCan(editor, "catalog:edit");
  const canViewReporting = editorCan(editor, "reporting:view");
  const products = canEditCatalog ? await listProductsForConsole() : [];

  return (
    <>
      <ConsoleHeader editor={editor} />
      <h1 className="text-3xl font-bold tracking-tight">Editor console</h1>
      {canEditCatalog ? (
        <p className="mt-2 text-slate-700">
          Create and maintain Products and their Retailer Offers. Only published offers are shown to shoppers.
        </p>
      ) : canViewReporting ? (
        <p className="mt-2 text-slate-700">
          Use{" "}
          <Link href="/editor/reporting" className={linkClass}>
            Owner reporting
          </Link>{" "}
          to review qualified outbound clicks, Confirmed Affiliate Earnings, offer freshness, and report quality.
        </p>
      ) : (
        <p className="mt-2 text-slate-700">
          Use{" "}
          <Link href="/editor/ingestion" className={linkClass}>
            Feed ingestion
          </Link>{" "}
          to check Import Runs and pause or resume Feed Sources.
        </p>
      )}

      {canEditCatalog && (
        <section aria-labelledby="products-heading" className="mt-8">
          <h2 id="products-heading" className="text-xl font-semibold">
            Products
          </h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <caption className="sr-only">Products</caption>
              <thead>
                <tr className="border-b border-slate-300">
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Product
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Category
                  </th>
                  <th scope="col" className="py-2 pr-4 text-right font-semibold">
                    Offers
                  </th>
                  <th scope="col" className="py-2 pr-4 text-right font-semibold">
                    Published
                  </th>
                  <th scope="col" className="py-2 text-right font-semibold">
                    Needing match review
                  </th>
                </tr>
              </thead>
              <tbody>
                {products.map((product) => {
                  const variant = variantSummary(product);
                  return (
                    <tr key={product.id} className="border-b border-slate-200">
                      <th scope="row" className="py-3 pr-4 font-medium">
                        <Link href={`/editor/products/${product.id}`} className={linkClass}>
                          {productDisplayName(product)}
                          {variant && ` – ${variant}`}
                        </Link>
                      </th>
                      <td className="py-3 pr-4">{product.categoryName ?? "Uncategorised"}</td>
                      <td className="py-3 pr-4 text-right tabular-nums">{product.offerCount}</td>
                      <td className="py-3 pr-4 text-right tabular-nums">{product.publishedOfferCount}</td>
                      <td className="py-3 text-right tabular-nums">{product.offersNeedingReview}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
