// Conservative reading of a feed's free-text delivery restrictions (e.g.
// Awin's `delivery_restrictions`, "Not available in Northern Ireland").
// Only whole statements about the four launch nations are read: "no delivery
// to <nations>", "<nations> only" / "only delivers to <nations>", and UK-wide
// delivery. Anything else (UK mainland, Highlands and islands, surcharges,
// postcodes…) leaves the text not understood, so callers treat the affected
// availability and costs as unknown. The text itself is always kept and shown.
import type { DeliveryRegion } from "@/modules/catalog";

export type ParsedDeliveryRestrictions = {
  /** Nations the text states unambiguously; others are unknown. */
  availability: Partial<Record<DeliveryRegion, "available" | "unavailable">>;
  /** False when any part of the text wasn't read or contradicts itself. */
  understood: boolean;
};

const NATIONS: DeliveryRegion[] = ["england", "scotland", "wales", "northern_ireland"];

const nationNames: Record<string, DeliveryRegion> = {
  england: "england",
  scotland: "scotland",
  wales: "wales",
  "northern ireland": "northern_ireland",
  ni: "northern_ireland",
};
/** Crown Dependencies aren't launch nations, so statements about them don't affect availability. */
const crownDependencies = new Set(["isle of man", "channel islands", "jersey", "guernsey", "alderney", "sark"]);

const NOT_DELIVERED =
  /^(?:we )?(?:no deliver(?:y|ies)|(?:does not|doesn't|do not|don't|cannot|can't|can not|will not|won't) deliver|not (?:available|delivered|deliverable)|unavailable|excludes|excluding)(?: (?:to|in|for))? (.+)$/;
const ONLY = [/^(?:we )?only deliver(?:s)? (?:to|in) (.+)$/, /^(?:(?:we )?deliver(?:s)?|delivery|deliveries|available) (?:to|in) (.+) only$/, /^(.+) only$/];
const UK_WIDE =
  /^(?:(?:uk|united kingdom)[- ]wide delivery|(?:we )?deliver(?:s|y|ies)? (?:to|across|throughout) (?:the )?(?:whole (?:of the )?)?(?:uk|united kingdom))$/;

/** The launch nations a list names, or null if it names anything else. */
function nationList(text: string): DeliveryRegion[] | null {
  const items = text
    .split(/\s*(?:,|&|\/|\band\b|\bor\b)\s*/)
    .map((item) => item.trim().replace(/^the /, ""))
    .filter(Boolean);
  if (!items.length) return null;
  const nations: DeliveryRegion[] = [];
  for (const item of items) {
    if (crownDependencies.has(item)) continue;
    const nation = nationNames[item];
    if (!nation) return null;
    nations.push(nation);
  }
  return nations;
}

function readClause(clause: string): Partial<Record<DeliveryRegion, "available" | "unavailable">> | null {
  if (UK_WIDE.test(clause)) return Object.fromEntries(NATIONS.map((nation) => [nation, "available" as const]));
  const excluded = NOT_DELIVERED.exec(clause);
  if (excluded) {
    const nations = nationList(excluded[1]!);
    return nations && Object.fromEntries(nations.map((nation) => [nation, "unavailable" as const]));
  }
  for (const pattern of ONLY) {
    const only = pattern.exec(clause);
    if (!only) continue;
    const nations = nationList(only[1]!);
    if (!nations) return null;
    return Object.fromEntries(NATIONS.map((nation) => [nation, nations.includes(nation) ? "available" : "unavailable"]));
  }
  return null;
}

export function parseDeliveryRestrictions(text: string): ParsedDeliveryRestrictions {
  const normalised = text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\bn\.?\s+ireland\b/g, "northern ireland")
    .replace(/\s+/g, " ");
  const clauses = normalised
    .split(/[.;\n]+/)
    .map((clause) => clause.trim())
    .filter(Boolean);

  let understood = true;
  const stated: Partial<Record<DeliveryRegion, "available" | "unavailable">> = {};
  const contradicted = new Set<DeliveryRegion>();
  for (const clause of clauses) {
    const read = readClause(clause);
    if (!read) {
      understood = false;
      continue;
    }
    for (const [nation, availability] of Object.entries(read) as [DeliveryRegion, "available" | "unavailable"][]) {
      if (stated[nation] && stated[nation] !== availability) contradicted.add(nation);
      stated[nation] = availability;
    }
  }
  for (const nation of contradicted) delete stated[nation];
  return { availability: stated, understood: understood && contradicted.size === 0 };
}
