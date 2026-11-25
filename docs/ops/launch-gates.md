# Launch Gates & Production Readiness Checklist

Public launch MUST NOT begin until every blocking gate below is verified and signed off. Automated technical gates are verified in CI and against the isolated test PostgreSQL database; external legal, provider, and managed-hosting gates require explicit human sign-off.

## 1. Automated Technical Gates (Verified in Repo)

| Gate | Requirement | Verification | Status |
| --- | --- | --- | --- |
| Public browse, search, redirect health | First-party `/api/health` monitors app + PostgreSQL separately from external feeds; external failures fail safely | `GET /api/health`, `e2e/readiness.spec.ts` | Implemented & tested |
| Performance & Core Web Vitals | Core public pages p75 LCP ≤ 2.5 s, p75 INP ≤ 200 ms, p75 CLS ≤ 0.1; initial-catalog search p95 < 500 ms | `npm run ops:bench-search`, `e2e/readiness.spec.ts` | Verified locally |
| Accessibility (WCAG 2.2 AA) | Core discovery, offer, report, contact, editor, reporting, and click-through flows pass WCAG 2.2 AA + keyboard navigation | Axe WCAG 2.2 AA checks across `e2e/*.spec.ts` and `e2e/readiness.spec.ts` | Verified locally |
| Pre-deploy & migration safety | Automated `predeploy` gate (`lint`, `typecheck`, `test`, `build`), backward-compatible Drizzle migrations, independent ingestion pause | `npm run predeploy`, `npm run ingest:pause`, `/editor/ingestion` | Implemented & tested |
| Backup & restore drill (local) | `pg_dump` / `pg_restore` drill verifies full schema + row integrity well within RTO ≤ 4 h | `npm run ops:restore-drill` (`scripts/verify-backup-restore.sh`) | Verified locally |
| Automated alerting & stale suppression | Critical feed failures alert within 15 min (`ops:check-alerts` scheduled every 5 min); stale offers (> 24 h) automatically lose Deal status & savings claims 24/7 | `npm run ops:check-alerts`, `src/modules/ops/alerts.test.ts`, `e2e/freshness-and-reports.spec.ts` | Implemented & tested |
| System-level acceptance suite | Full Playwright acceptance suite passes against isolated test PostgreSQL + deterministic feed/network fixtures | `npm run test:e2e` | Verified locally |

## 2. Blocking Pre-Launch Human & External Gates (MUST PASS BEFORE PUBLIC LAUNCH)

- [ ] **UK Legal Review Sign-Off (BLOCKING)**: A qualified UK solicitor has reviewed and signed off:
  - Affiliate disclosure wording (`/affiliate-disclosure`, inline `AffiliateDisclosure`, footer notice, `rel="sponsored nofollow"`).
  - Price, comparison-price, and promotion/coupon/cashback claims (CAP Code / DMCCA / CMA guidance; ADR 0003 & ADR 0004).
  - Privacy, cookie-free anonymous click recording, 90-day click retention, and shopper reporting (`/go/[offerId]`, `/report`, `/contact`).
  - Site terms of use and merchant attribution obligations.
- [ ] **Pilot Affiliate Network Approvals & Access (BLOCKING — see Issue #3)**:
  - Approved affiliate network account and programme memberships for pilot retailers.
  - Live product-feed access verified, network adapter implemented alongside `src/modules/ingestion/fixture-feed.ts`, and `trackingDomains` verified against approved network hosts.
  - Asset, image, description, and link permissions confirmed for each pilot retailer.
  - Live affiliate-network commission reporting format verified against `saveora-commission-report/v1` (or network parser added).
- [ ] **Owner-Approved Deal Rules Calibration (BLOCKING)**:
  - `config/deal-rules.json` populated from pilot-feed sampling with `"status": "approved"` and calibration metadata (`approvedBy`, `approvedOn`, `basis`), replacing provisional thresholds.
- [ ] **Managed Staging & Production Environment Sign-Off (BLOCKING)**:
  - Separate UK/EU staging and production hosting + managed PostgreSQL provisioned with PITR (RPO ≤ 1 hour, RTO ≤ 4 hours).
  - Live staging restore drill and release rollback rehearsal executed and logged in `docs/ops/backup-and-recovery.md` and `docs/ops/deployment-and-rollback.md`.
  - External uptime monitor configured for `/api/health` (99.9% monthly target) and 5-minute alert schedule configured for `npm run ops:check-alerts` (< 15-minute alert SLA).
  - Real support/escalation inbox configured on `/contact` (replacing `support@saveora.example`).
