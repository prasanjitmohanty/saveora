# Savings are evidenced only by our own Price Observations or an Editor's record, never by a feed's was price

A **Deal** claims a saving, so its comparison price must be traceable. We accept exactly two kinds of evidence: the platform's own **Price Observations** of the same **Retailer Offer** (the lowest price observed in the category's lookback window before the current price took effect, provided at least one earlier price was observed continuously for the category's minimum number of days), and a comparison price an **Editor** entered with its source and observation time (unless we observed a lower earlier price in the window). A feed-supplied was/RRP price is kept with its provenance but is never evidence on its own, because affiliate feeds routinely carry inflated or stale reference prices we cannot verify. The current price must itself have been observed within 24 hours, and Deal status is derived from per-category **Deal Rules** (minimum percent and minimum pence, both required) on every read rather than stored.

## Considered Options

- Trusting a feed's was price when it comes with promotion terms (the #5 import behaviour): rejected; it is the retailer's claim, not evidence.
- Comparing with the most recent established earlier price: rejected; a price raised shortly before a reduction would overstate the saving, so the lowest earlier price in the window is used.
- Materialising Deal status on write: rejected for now; it depends on the current time (24-hour freshness, lookback windows) and on configuration, so it would go stale between Import Runs. Discovery features read `listOfferDealStatuses`; materialise into a read table refreshed by the scheduled job only if that becomes too slow.
- Editor-managed thresholds in the database: rejected for now; Deal Rules are calibrated decisions the platform owner signs off, so they live in a versioned file (`config/deal-rules.json`) where every change is reviewed and each approved rule records its calibration (who approved it, when, on what pilot-feed data).

## Consequences

- A new catalog, or a newly imported offer, has few Deals until enough history accrues (by default at least 14 days of observations before a price reduction), and none at all in a category until its Deal Rule is approved.
- Manual Offers and Editor-evidenced comparison prices only support a claim while an Editor re-checks the offer at least every 24 hours.
- Price Observations are retained for at least 12 months (a database trigger rejects deleting younger rows) so every claim stays traceable.
