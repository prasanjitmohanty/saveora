import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { absoluteUrl } from "@/lib/site";

// Search results stay crawlable so crawlers can see their noindex; the editor console is private.
export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();
  return {
    rules: { userAgent: "*", allow: "/", disallow: "/editor" },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
