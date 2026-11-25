# First-party click-through redirect and anonymous 90-day click retention

Every public retailer action goes through a first-party redirect (`/go/[offerId]`) rather than linking straight to a retailer or affiliate network. On every request, the `clicks` module checks that the Retailer Offer is still published and unexpired, that its retailer URL is an `https` URL on one of the retailer's approved domains, and — for an Affiliate Link — that the offer came from a registered Feed Source covering that retailer and the tracking URL is an `https` URL on one of that source's approved `trackingDomains`. Validated requests receive an immediate `302 Found` (`Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, no cookies); invalid, missing, unpublished, or expired links return a standalone `404` or `410` page with a link back to the Product. Each shopper click records only `offer_id`, `retailer_id`, `feed_source_key`, `link_kind`, `clicked_at`, and (for Affiliate Clicks) a fresh random `click_reference` passed to the network's click reference parameter — never IP address, user agent, referrer, fingerprint, or any user identifier. `HEAD` requests and speculative browser prefetches are validated and redirected without recording a click. Raw clicks older than 90 days are rolled up by whole Europe/London day into `outbound_click_daily_counts` and deleted in the same statement by a scheduled daily job (`npm run clicks:rollup`).

## Considered Options

- Linking straight to affiliate tracking URLs with client-side click beacons: rejected. Client beacons break without JavaScript, can be blocked, and let stale or unapproved links linger in cached HTML; server-side validation on `/go/[offerId]` guarantees invalid or withdrawn links never redirect.
- Showing a redirect interstitial page: rejected. It slows shoppers down; the Affiliate Disclosure is shown directly next to recommendations and retailer actions, and the full `/affiliate-disclosure` page is linked from every disclosure notice and the site footer.
- Deleting raw clicks on a rolling second-by-second cutoff instead of whole London days: rejected. Splitting a day between `outbound_clicks` and `outbound_click_daily_counts` complicates reporting; rolling up whole London days before midnight 90 days ago keeps raw rows and daily counts cleanly disjoint and guarantees every click is counted once.

## Consequences

- Public pages call `listOfferLinks` (from `@/modules/clicks`) so links that fail validation are rendered as unavailable text rather than dead links, using the exact same rules as `/go/[offerId]`.
- `config/ingestion-sources.json` carries each Feed Source's approved `trackingDomains`; without them, imported offers fall back to Direct Retailer Links.
- A failure to insert an `outbound_clicks` row is logged and never blocks a validated shopper redirect.
- Hosting runs `npm run clicks:rollup` daily alongside `npm run ingest:run`, outside web requests.
