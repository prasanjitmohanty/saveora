import type { OfferLinkView } from "@/modules/clicks";
import { linkClass } from "./styles";

/**
 * Where to buy, through the click-through redirect: a plain link (never
 * prefetched) in the same tab. Affiliate Links are `rel="sponsored nofollow"`
 * and Direct Retailer Links `rel="nofollow"`, each labelled in text. A link
 * that fails validation is shown as unavailable text, never as a dead link.
 */
export function RetailerAction({ retailerName, link }: { retailerName: string; link: OfferLinkView | undefined }) {
  if (!link?.available) {
    return (
      <div className="space-y-1">
        <p className="font-medium text-slate-700">Retailer link unavailable</p>
        <p className="text-sm text-slate-700">
          {link?.reason === "missing"
            ? `${retailerName} hasn’t given us a link for this offer.`
            : `We couldn’t confirm this link goes to ${retailerName}’s website, so we’ve turned it off.`}
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-1">
      <a
        href={link.href}
        rel={link.kind === "affiliate" ? "sponsored nofollow" : "nofollow"}
        className={`${linkClass} inline-flex min-h-11 items-center`}
      >
        View at {retailerName}
      </a>
      <p className="text-sm text-slate-700">
        {link.kind === "affiliate"
          ? "Affiliate link – we may earn commission"
          : "Direct retailer link – we don’t earn commission"}
      </p>
    </div>
  );
}
