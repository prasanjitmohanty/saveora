import Link from "next/link";
import { linkClass } from "./styles";

/** The Affiliate Disclosure shown next to offer recommendations and their retailer actions. */
export function AffiliateDisclosure({ id }: { id: string }) {
  return (
    <div role="note" aria-labelledby={id} className="mt-3 rounded border border-slate-300 bg-slate-50 p-3 text-sm">
      <p>
        <strong id={id}>Affiliate Disclosure</strong>: some retailer links here are affiliate links. If you buy after
        following one, we may earn commission from the retailer, at no extra cost to you. Direct retailer links earn us
        nothing. Commission never affects which offers we show or their order.{" "}
        <Link href="/affiliate-disclosure" className={linkClass}>
          How we make money
        </Link>
      </p>
    </div>
  );
}
