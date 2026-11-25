import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { absoluteUrl } from "@/lib/site";

// Search results stay crawlable so crawlers can see their noindex; the editor console is private
// and /go click-through redirects shouldn't be crawled.
export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/editor", "/go", "/report"] },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
