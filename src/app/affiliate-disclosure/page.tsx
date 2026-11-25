import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { RAW_CLICK_RETENTION_DAYS } from "@/modules/clicks";
import { linkClass } from "../_components/styles";

export const metadata: Metadata = {
  title: "Affiliate disclosure",
  description: "How Saveora may earn commission from retailer links, and what we record when you follow one.",
  alternates: { canonical: "/affiliate-disclosure" },
};

export default async function AffiliateDisclosurePage() {
  // Rendered per request so its canonical URL uses the runtime SITE_URL.
  await connection();
  return (
    <article className="max-w-3xl">
      <h1 className="text-3xl font-bold tracking-tight">Affiliate disclosure</h1>
      <p className="mt-4">
        Saveora is free to use. Some of our links to retailers are affiliate links: an affiliate network tells the
        retailer that you came from us, and if you buy, the retailer may pay us a commission.
      </p>

      <h2 className="mt-8 text-xl font-semibold">What commission changes</h2>
      <p className="mt-2">
        Commission never changes the price you pay. It never decides which offers we show, whether an offer is a Deal,
        or the order offers are listed in.{" "}
        <Link href="/how-we-rank" className={linkClass}>
          How we rank Deals
        </Link>
      </p>

      <h2 className="mt-8 text-xl font-semibold">How to tell which links earn commission</h2>
      <p className="mt-2">Every retailer link is labelled next to it:</p>
      <ul className="mt-2 list-disc space-y-2 pl-6">
        <li>
          <strong>Affiliate link – we may earn commission</strong>: the link goes through the retailer’s affiliate
          network before reaching the retailer.
        </li>
        <li>
          <strong>Direct retailer link – we don’t earn commission</strong>: the link goes straight to the retailer and
          earns us nothing.
        </li>
      </ul>

      <h2 className="mt-8 text-xl font-semibold">What we record when you follow a link</h2>
      <p className="mt-2">
        Retailer links go through our own web address first (it starts with /go/). There we check that the offer is
        still listed and that the link goes to the retailer’s approved website or its approved affiliate network, then
        send you on straight away. If a link fails those checks, we don’t send you anywhere.
      </p>
      <p className="mt-2">
        We record only which offer you followed, its retailer and affiliate network, whether it was an affiliate or a
        direct link, and the time. We don’t record your IP address, your browser or device, the page you came from, or
        anything else that could identify you, and we don’t set cookies. For an affiliate link we add a random reference
        made for that one click, so the network can tell us which clicks led to a commission; it isn’t linked to you.
      </p>
      <p className="mt-2">
        We keep each click record for {RAW_CLICK_RETENTION_DAYS} days. After that we keep only the number of clicks
        each offer had per day.
      </p>

      <h2 className="mt-8 text-xl font-semibold">After you leave Saveora</h2>
      <p className="mt-2">
        Affiliate networks and retailers have their own privacy and cookie policies. A network may set its own cookie
        when you arrive through an affiliate link, so that it can credit us if you buy.
      </p>
    </article>
  );
}
