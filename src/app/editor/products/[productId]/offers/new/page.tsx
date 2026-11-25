import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getProductForEditing, productDisplayName } from "@/modules/catalog";
import { ConsoleHeader } from "../../../../_components/console-header";
import { linkClass } from "../../../../_components/fields";
import { OfferForm } from "../../../../_components/offer-form";
import { offerFormOptions } from "../../../../_lib/offer-form-options";
import { requireEditor } from "../../../../_lib/require-editor";
import { createOfferAction } from "../../../../console-actions";

export const metadata: Metadata = { title: "Add a Retailer Offer" };

type Props = { params: Promise<{ productId: string }> };

export default async function NewOfferPage({ params }: Props) {
  const editor = await requireEditor("catalog:edit");
  const product = await getProductForEditing((await params).productId);
  if (!product) notFound();
  const options = await offerFormOptions();

  return (
    <>
      <ConsoleHeader editor={editor} />
      <h1 className="text-3xl font-bold tracking-tight">Add a Retailer Offer</h1>
      <p className="mt-2 mb-6 text-slate-700">
        For{" "}
        <Link href={`/editor/products/${product.id}`} className={linkClass}>
          {productDisplayName(product)}
        </Link>
        . The offer is saved as a draft; publish it from the offer page.
      </p>
      <OfferForm
        action={createOfferAction.bind(null, product.id)}
        options={options}
        defaults={{
          retailerSlug: "",
          price: "",
          stockStatus: "",
          retailerUrl: "",
          deliveryRegions: [],
          purchaseConditions: "",
          sourceDetails: "",
          expiresOn: "",
          recheckOn: "",
          comparisonPrice: "",
          comparisonPriceSource: "",
          comparisonPriceObservedAt: "",
        }}
        submitLabel="Save Retailer Offer"
      />
    </>
  );
}
