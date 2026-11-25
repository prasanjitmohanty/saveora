import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { absoluteUrl } from "@/lib/site";
import { listCategoryTree, listIndexableProducts, listRetailers } from "@/modules/catalog";

// Indexable pages only: no search results, filtered variants or the editor console.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const [categories, retailers, products] = await Promise.all([
    listCategoryTree(),
    listRetailers(),
    listIndexableProducts(),
  ]);
  return [
    { url: absoluteUrl("/") },
    { url: absoluteUrl("/how-we-rank") },
    { url: absoluteUrl("/affiliate-disclosure") },
    { url: absoluteUrl("/contact") },
    ...categories.flatMap((category) => [category, ...category.children]).map((category) => ({
      url: absoluteUrl(`/categories/${category.slug}`),
    })),
    ...retailers.map((retailer) => ({ url: absoluteUrl(`/retailers/${retailer.slug}`) })),
    ...products.map((product) => ({ url: absoluteUrl(`/products/${product.slug}`), lastModified: product.lastModified })),
  ];
}
