import Link from "next/link";
import { connection } from "next/server";
import { listProducts, productDisplayName, variantSummary } from "@/modules/catalog";

export default async function HomePage() {
  await connection();
  const products = await listProducts();

  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Compare UK retailer offers</h1>
      <p className="mt-2 text-slate-700">See current prices and availability for a product across retailers.</p>

      <section aria-labelledby="products-heading" className="mt-8">
        <h2 id="products-heading" className="text-xl font-semibold">
          Products
        </h2>
        {products.length === 0 ? (
          <p className="mt-4 text-slate-700">No products are available yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-200 rounded-lg border border-slate-200">
            {products.map((product) => {
              const variant = variantSummary(product);
              return (
                <li key={product.slug}>
                  <Link
                    href={`/products/${product.slug}`}
                    className="block px-4 py-3 font-medium text-brand-700 underline-offset-4 hover:bg-slate-50 hover:underline"
                  >
                    {productDisplayName(product)}
                    {variant && ` – ${variant}`}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
