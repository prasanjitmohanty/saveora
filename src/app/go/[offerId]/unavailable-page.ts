import type { ClickThrough } from "@/modules/clicks";

type Refusal = Exclude<ClickThrough, { outcome: "redirect" }>;

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

function copy(refusal: Refusal): { status: number; heading: string; explanation: string; back: { href: string; text: string } } {
  switch (refusal.outcome) {
    case "not_found":
      return {
        status: 404,
        heading: "Retailer link not found",
        explanation: "We couldn’t find this retailer link, so we haven’t sent you anywhere.",
        back: { href: "/", text: "Browse Deals" },
      };
    case "withdrawn":
      return {
        status: 410,
        heading: "This offer is no longer available",
        explanation: `${refusal.retailerName}’s offer has ended or been withdrawn, so we haven’t sent you to the retailer.`,
        back: { href: `/products/${refusal.productSlug}`, text: "See current offers for this product" },
      };
    case "unavailable":
      return {
        status: 404,
        heading: "Retailer link unavailable",
        explanation:
          refusal.reason === "missing"
            ? `${refusal.retailerName} hasn’t given us a link for this offer, so we can’t send you there.`
            : `We couldn’t confirm that this link goes to ${refusal.retailerName}’s website, so we haven’t sent you there.`,
        back: { href: `/products/${refusal.productSlug}`, text: "Back to this product’s offers" },
      };
  }
}

/**
 * The page shown instead of a redirect. A route handler can't render the app
 * layout, so this is a small standalone document in the site's colours.
 */
export function unavailablePage(refusal: Refusal): { status: number; html: string } {
  const { status, heading, explanation, back } = copy(refusal);
  const html = `<!DOCTYPE html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(heading)} | Saveora</title>
<style>
body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; color: #0f172a; line-height: 1.5; }
header, main { max-width: 72rem; margin: 0 auto; padding: 1rem; }
header { border-bottom: 1px solid #e2e8f0; }
a { color: #0f5132; font-weight: 500; text-underline-offset: 4px; display: inline-flex; min-height: 2.75rem; align-items: center; }
a:hover { color: #0b3d26; }
:focus-visible { outline: 3px solid #1d4ed8; outline-offset: 2px; }
.home { font-size: 1.25rem; font-weight: 700; text-decoration: none; }
h1 { font-size: 1.875rem; letter-spacing: -0.025em; margin: 1rem 0 0.5rem; }
p { color: #334155; }
</style>
</head>
<body>
<header><a class="home" href="/">Saveora</a></header>
<main>
<h1>${escapeHtml(heading)}</h1>
<p>${escapeHtml(explanation)}</p>
<p><a href="${escapeHtml(back.href)}">${escapeHtml(back.text)}</a></p>
</main>
</body>
</html>
`;
  return { status, html };
}
