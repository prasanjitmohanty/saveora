import { followOfferLink, isSpeculativeRequest } from "@/modules/clicks";
import { unavailablePage } from "./unavailable-page";

// The first-party click-through redirect for every retailer action on public
// pages. It validates the offer's link on every request and never sets cookies.
// 302 Found: a temporary redirect, because where an offer leads changes with
// the offer; crawlers don't treat it as the page's permanent address, and
// `no-store` stops browsers and proxies caching it, so every click reaches us.
const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };

async function clickThrough(request: Request, { params }: RouteContext<"/go/[offerId]">, method: "GET" | "HEAD") {
  const { offerId } = await params;
  // HEAD requests and browser prefetches are validated like clicks but never recorded.
  const record = method === "GET" && !isSpeculativeRequest(request.headers);
  const result = await followOfferLink(offerId, { record });
  if (result.outcome === "redirect") {
    return new Response(null, { status: 302, headers: { ...headers, Location: result.location } });
  }
  const page = unavailablePage(result);
  return new Response(method === "HEAD" ? null : page.html, {
    status: page.status,
    headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
  });
}

export function GET(request: Request, context: RouteContext<"/go/[offerId]">) {
  return clickThrough(request, context, "GET");
}

export function HEAD(request: Request, context: RouteContext<"/go/[offerId]">) {
  return clickThrough(request, context, "HEAD");
}
