import Link from "next/link";
import type { DealSort } from "@/modules/catalog";
import { linkClass } from "./styles";

const explanations: Record<DealSort, string> = {
  relevance: "Closest matches first: exact barcode or model number, then exact name, then brand, model and title words.",
  recommended:
    "Recommended order weighs the verified saving, how recently the price dropped and how reliably the retailer’s offers pass our checks.",
  newest: "Most recent price drops first.",
  saving: "Biggest verified saving (percentage) first.",
};

/** A short explanation of the current order, linking to the full explanation. */
export function RankingNote({ sort }: { sort: DealSort }) {
  return (
    <p className="mt-2 text-sm text-slate-700">
      {explanations[sort]} Commission never affects the order.{" "}
      <Link href="/how-we-rank" className={linkClass}>
        How we rank
      </Link>
    </p>
  );
}
