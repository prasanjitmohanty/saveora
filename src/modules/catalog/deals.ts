// Deal qualification: pure rules deciding whether a Retailer Offer's current
// price is evidenced, which comparison price (if any) is traceable evidence for
// a saving, and whether that saving meets its category's Deal Rule. Callers
// pass `now`, so every rule is evaluated against an injected clock.
import type { Money } from "@/lib/money";

const DAY_MS = 24 * 60 * 60 * 1000;

/** A current price must have been observed within this long to support a savings claim. */
export const FRESHNESS_WINDOW_MS = DAY_MS;

/**
 * A run of consecutive Price Observations of one Retailer Offer at one price,
 * with no gap longer than the freshness window between them.
 */
export type PriceObservationSpan = {
  price: Money;
  firstObservedAt: Date;
  lastObservedAt: Date;
};

/** Who supplied a comparison price stored on a Retailer Offer. */
export type ComparisonPriceOrigin = "editor" | "feed";

/** A comparison ("was") price stored on a Retailer Offer, with its stated evidence. */
export type StoredComparisonPrice = {
  price: Money;
  source: string;
  observedAt: Date;
  origin: ComparisonPriceOrigin;
};

/**
 * A category's Deal Rule. Both minimums must be met. Thresholds are whole
 * numbers: percent of the comparison price and pence.
 */
export type DealRule = {
  minSavingPercent: number;
  minSavingPence: number;
  /** How far back (in days) comparison evidence may come from. */
  lookbackDays: number;
  /** How long (in days) an earlier price must have been continuously observed to count. */
  minEstablishedDays: number;
};

export type ComparisonEvidence =
  /** The platform observed the Retailer Offer at this price continuously from `from` to `to`. */
  | { kind: "price_history"; price: Money; from: Date; to: Date }
  /** An Editor recorded this price from `source`, as observed at `observedAt`. */
  | { kind: "editor"; price: Money; source: string; observedAt: Date };

export type VerifiedSaving = {
  currentPrice: Money;
  comparisonPrice: Money;
  amount: Money;
  /** Whole percent of the comparison price, rounded down so it is never overstated. */
  percent: number;
  evidence: ComparisonEvidence;
};

export type PriceFreshness = "fresh" | "stale";

export type OfferPricing = {
  /** `stale` when the current price hasn't been observed within the freshness window. */
  freshness: PriceFreshness;
  /** When the current price was last observed; null if it never was. */
  lastVerifiedAt: Date | null;
  /**
   * When the platform first observed the current price, in its latest unbroken
   * run of observations at that price (a Deal's start); null if never observed.
   */
  currentPriceSince: Date | null;
  /** The evidenced saving on the current price, whether or not it is large enough for a Deal. */
  verifiedSaving: VerifiedSaving | null;
  isDeal: boolean;
  /** True when an open shopper report temporarily pauses savings claims while editors check the offer. */
  claimsPausedForReport?: boolean;
};

export type OfferPricingInput = {
  currentPrice: Money;
  /** The offer's Price Observation spans, in any order. */
  observations: PriceObservationSpan[];
  comparisonPrice: StoredComparisonPrice | null;
  /** The Deal Rule of the offer's Product category; null when none is configured. */
  rule: DealRule | null;
  now: Date;
};

function samePrice(a: Money, b: Money): boolean {
  return a.amountMinor === b.amountMinor && a.currency === b.currency;
}

/**
 * The evidence rule. Price history: the comparison price is the lowest price
 * the platform observed for this offer in the lookback window before its
 * current price took effect, and it counts only if at least one of those
 * earlier prices was observed continuously for the rule's minimum number of
 * days inside the window (so a brief spike is never a reference, while a brief
 * lower price always caps it). Editor evidence: an Editor's comparison price
 * with its source and an observation time inside the window counts, unless the
 * platform observed a lower earlier price in the window. Feed-supplied was/RRP
 * prices are never evidence. When both kinds qualify, the lower price is used.
 */
function comparisonEvidence(input: OfferPricingInput, rule: DealRule, spans: PriceObservationSpan[]) {
  const { currentPrice, now } = input;
  const windowStart = new Date(now.getTime() - rule.lookbackDays * DAY_MS);

  let currentSince = spans.length;
  while (currentSince > 0 && samePrice(spans[currentSince - 1]!.price, currentPrice)) currentSince--;
  const earlier = spans.slice(0, currentSince).filter((span) => span.lastObservedAt >= windowStart);
  const lowestEarlier = earlier.length
    ? Math.min(...earlier.map((span) => span.price.amountMinor))
    : null;

  const clipped = earlier.map((span) => ({
    span,
    from: span.firstObservedAt > windowStart ? span.firstObservedAt : windowStart,
  }));
  const established = clipped.some(
    ({ span, from }) => span.lastObservedAt.getTime() - from.getTime() >= rule.minEstablishedDays * DAY_MS,
  );
  const candidates: ComparisonEvidence[] = [];
  const reference = clipped.filter(({ span }) => span.price.amountMinor === lowestEarlier).at(-1);
  if (established && reference) {
    candidates.push({
      kind: "price_history",
      price: reference.span.price,
      from: reference.from,
      to: reference.span.lastObservedAt,
    });
  }
  const stored = input.comparisonPrice;
  if (stored?.origin === "editor" && stored.observedAt >= windowStart && stored.observedAt <= now) {
    candidates.push({ kind: "editor", price: stored.price, source: stored.source, observedAt: stored.observedAt });
  }

  return candidates
    .filter((candidate) => candidate.price.currency === currentPrice.currency)
    .filter((candidate) => candidate.price.amountMinor > currentPrice.amountMinor)
    .filter((candidate) => lowestEarlier === null || candidate.price.amountMinor <= lowestEarlier)
    .sort((a, b) => a.price.amountMinor - b.price.amountMinor)[0];
}

/**
 * Whether a Retailer Offer's current price is fresh, what saving (if any) is
 * evidenced against it, and whether that saving qualifies it as a Deal under
 * its category's Deal Rule. A Deal is only ever derived, never assigned.
 */
export function assessOfferPricing(input: OfferPricingInput): OfferPricing {
  const { currentPrice, rule, now } = input;
  const spans = [...input.observations].sort(
    (a, b) =>
      a.lastObservedAt.getTime() - b.lastObservedAt.getTime() ||
      a.firstObservedAt.getTime() - b.firstObservedAt.getTime(),
  );
  const latest = spans.at(-1);
  const lastVerifiedAt = latest && samePrice(latest.price, currentPrice) ? latest.lastObservedAt : null;
  const freshness: PriceFreshness =
    lastVerifiedAt && now.getTime() - lastVerifiedAt.getTime() <= FRESHNESS_WINDOW_MS ? "fresh" : "stale";
  let currentRunStart = spans.length;
  while (currentRunStart > 0 && samePrice(spans[currentRunStart - 1]!.price, currentPrice)) currentRunStart--;
  const currentPriceSince = lastVerifiedAt ? spans[currentRunStart]!.firstObservedAt : null;

  const unclaimed: OfferPricing = { freshness, lastVerifiedAt, currentPriceSince, verifiedSaving: null, isDeal: false };
  if (freshness === "stale" || !rule) return unclaimed;
  const evidence = comparisonEvidence(input, rule, spans);
  if (!evidence) return unclaimed;

  const amount = evidence.price.amountMinor - currentPrice.amountMinor;
  const comparison = evidence.price.amountMinor;
  const verifiedSaving: VerifiedSaving = {
    currentPrice,
    comparisonPrice: evidence.price,
    amount: { amountMinor: amount, currency: currentPrice.currency },
    percent: Math.floor((amount * 100) / comparison),
    evidence,
  };
  const isDeal = amount >= rule.minSavingPence && amount * 100 >= rule.minSavingPercent * comparison;
  return { freshness, lastVerifiedAt, currentPriceSince, verifiedSaving, isDeal };
}
