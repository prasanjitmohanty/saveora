import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { formatMoney } from "@/lib/money";
import {
  getProductForEditing,
  listAuditHistory,
  listCategories,
  productDisplayName,
  publicationStateLabels,
  stockStatusLabels,
} from "@/modules/catalog";
import { AuditHistory } from "../../_components/audit-history";
import { ConsoleHeader } from "../../_components/console-header";
import { linkClass } from "../../_components/fields";
import { ProductForm } from "../../_components/product-form";
import { requireEditor } from "../../_lib/require-editor";
import { updateProductAction } from "../../console-actions";

type Props = { params: Promise<{ productId: string }> };

const loadProduct = cache(async (productId: string) => {
  await requireEditor("catalog:edit");
  const product = await getProductForEditing(productId);
  if (!product) notFound();
  return product;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const product = await loadProduct((await params).productId);
  return { title: `Edit ${productDisplayName(product)}` };
}

export default async function EditProductPage({ params }: Props) {
  const editor = await requireEditor("catalog:edit");
  const product = await loadProduct((await params).productId);
  const [categories, history] = await Promise.all([listCategories(), listAuditHistory("product", product.id)]);

  return (
    <>
      <ConsoleHeader editor={editor} />
      <h1 className="text-3xl font-bold tracking-tight">{productDisplayName(product)}</h1>
      <p className="mt-2">
        <Link href={`/products/${product.slug}`} className={linkClass}>
          View public Product page
        </Link>
      </p>

      <section aria-labelledby="offers-heading" className="mt-8">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <h2 id="offers-heading" className="text-xl font-semibold">
            Retailer Offers
          </h2>
          <Link href={`/editor/products/${product.id}/offers/new`} className={linkClass}>
            Add a Retailer Offer
          </Link>
        </div>
        {product.offers.length === 0 ? (
          <p className="mt-3 text-slate-700">This Product has no Retailer Offers yet.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <caption className="sr-only">Retailer Offers for this Product</caption>
              <thead>
                <tr className="border-b border-slate-300">
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Retailer
                  </th>
                  <th scope="col" className="py-2 pr-4 text-right font-semibold">
                    Price
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Stock
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Publication
                  </th>
                  <th scope="col" className="py-2 font-semibold">
                    Product match
                  </th>
                </tr>
              </thead>
              <tbody>
                {product.offers.map((offer) => (
                  <tr key={offer.id} className="border-b border-slate-200">
                    <th scope="row" className="py-3 pr-4 font-medium">
                      <Link href={`/editor/offers/${offer.id}`} className={linkClass}>
                        {offer.retailerName}
                      </Link>
                    </th>
                    <td className="py-3 pr-4 text-right tabular-nums">
                      {formatMoney({ amountMinor: offer.priceMinor, currency: "GBP" })}
                    </td>
                    <td className="py-3 pr-4">{stockStatusLabels[offer.stockStatus]}</td>
                    <td className="py-3 pr-4">{publicationStateLabels[offer.publicationState]}</td>
                    <td className="py-3">{offer.needsMatchReview ? "Needs review" : "Confirmed"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="product-details-heading" className="mt-12">
        <h2 id="product-details-heading" className="mb-2 text-xl font-semibold">
          Product details
        </h2>
        <ProductForm
          action={updateProductAction.bind(null, product.id)}
          categories={categories}
          defaults={{
            brand: product.brand,
            name: product.name,
            variantAttributes: Object.entries(product.variantAttributes)
              .map(([attribute, value]) => `${attribute}: ${value}`)
              .join("\n"),
            gtin: product.gtin ?? "",
            mpn: product.mpn ?? "",
            categorySlug: product.categorySlug ?? "",
            bundleItems: product.bundleItems.map((item) => `${item.quantity} × ${item.reference}`).join("\n"),
          }}
          submitLabel="Save Product"
        />
      </section>

      <AuditHistory entries={history} />
    </>
  );
}
