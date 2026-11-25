# Monitoring, Alerting, and Escalation

## Availability Targets & Isolation

- **First-party SLO (99.9% monthly availability)**: Monitor public browse/search (`/`, `/search`) and first-party click-through (`/go/[offerId]`) via `GET /api/health` every 60 seconds.
  - `GET /api/health` returns `200 OK` (`Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, no cookies) when the Next.js server and PostgreSQL database respond normally, and `503 Service Unavailable` when first-party database connectivity fails.
- **External retailer & affiliate-network isolation**: External Feed Source health is reported separately in `external.feeds` inside `/api/health` and never flips first-party health to `503`. If an external feed fails, existing validated offers stay served without corruption, and stale offers automatically lose savings claims after 24 hours.

## Critical Feed Failure Alerting (≤ 15 Minutes)

- Schedule `npm run ops:check-alerts` every **5 minutes** (outside web requests) against the production database.
- `ops:check-alerts` inspects every enabled, unpaused Feed Source:
  - Exits non-zero with a `critical` alert if the latest Import Run failed, or if no Import Run has succeeded within 24 hours.
  - Paused and disabled sources do not page.
- Route non-zero exits from `npm run ingest:run`, `npm run clicks:rollup`, and `npm run ops:check-alerts` to the operations alerting channel within 5 minutes (meeting the ≤ 15-minute critical feed failure SLA).

## Automated Stale-Claim Suppression (24/7, Unattended)

- Stale-claim suppression requires **no human intervention or background sweeper**: `assessOfferPricing`, `searchDeals`, and `getProductPage` evaluate the 24-hour freshness window (`FRESHNESS_WINDOW_MS`) on every read against the current clock.
- Outside staffed hours, any offer whose current price was last observed more than 24 hours ago automatically leaves active Deal discovery and renders as explicitly **Unverified** with no savings claim.
- Corroborated shopper reports (`>= 2` open reports) automatically suppress the offer immediately, even outside staffed hours.

## Business-Hours Escalation Path

- **Staffed support window**: Monday to Friday, 09:00–17:00 UK time (Europe/London), excluding UK bank holidays. We do not promise 24/7 human support.
- **High-risk shopper reports** (`wrong_price`, `misleading_terms`, or corroborated reports): reviewed in `/editor/reports` within **1 UK business day**; savings claims are paused immediately upon receipt.
- **Public escalation route**: `/contact` (linked from every page footer and from `/report` acknowledgements).
- **Operational escalation**:
  1. Feed failure alert (`ops:check-alerts`) → Operator inspects `/editor/ingestion`, pauses failing Feed Source if malformed/corrupt (`npm run ingest:pause -- --source <key>`), retries once resolved (`npm run ingest:run -- --source <key>`).
  2. First-party outage (`/api/health` returning 503) → Platform owner checks managed hosting/PostgreSQL status and follows `docs/ops/deployment-and-rollback.md` or `docs/ops/backup-and-recovery.md`.
