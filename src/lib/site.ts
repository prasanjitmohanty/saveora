/** The public origin used for canonical URLs, the sitemap and robots.txt: `SITE_URL`, default http://localhost:3000. */
export function siteUrl(): URL {
  return new URL(process.env.SITE_URL || "http://localhost:3000");
}

/** An absolute URL on the public site for a path such as "/categories/technology". */
export function absoluteUrl(path: string): string {
  return new URL(path, siteUrl()).toString();
}
