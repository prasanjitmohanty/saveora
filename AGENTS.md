## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues; use the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the canonical labels `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, and `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Use the single-context layout: root `GLOSSARY.md` and `docs/adr/`. See `docs/agents/domain.md`.

## Development

### Stack

TypeScript (strict) modular monolith: Next.js App Router (server-rendered pages), Tailwind CSS v4 for all styling, PostgreSQL 18 via Drizzle ORM (`node-postgres` driver) with drizzle-kit migrations, Better Auth (email + password, mandatory TOTP) for the editor console. Node 24 (`.nvmrc`), npm. See `docs/adr/` for decisions.

### Setup

```sh
nvm use                     # Node 24
npm install
npx playwright install chromium
cp .env.example .env        # DATABASE_URL, TEST_DATABASE_URL, SITE_URL, BETTER_AUTH_URL, BETTER_AUTH_SECRET (openssl rand -base64 32), DEAL_RULES_FILE
npm run db:up && npm run db:migrate && npm run db:seed   # seed also imports the pilot and demo fixture feeds
npm run editor:provision -- --email you@example.com --name "Your Name"   # prompts for a password; --role operator for ingestion only
npm run dev                 # sign in at /editor; first sign-in enrols an authenticator app
```

### Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js dev server, production build, production server |
| `npm run lint` | ESLint (flat config, `eslint-config-next`) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest unit tests (`src/**/*.test.ts`) |
| `npm run test:e2e` | Starts the test database, then Playwright acceptance suite (`e2e/`) |
| `npm run db:up` / `db:test:up` / `db:down` | Start dev / test PostgreSQL in Docker, stop both |
| `npm run db:generate` | Generate a SQL migration from `src/modules/*/schema.ts` into `src/db/migrations/` |
| `npm run db:migrate` | Apply migrations to `DATABASE_URL` |
| `npm run db:seed` | Idempotently load deterministic fixtures into `DATABASE_URL`, then import the pilot fixture feed and the demo feed (see Discovery) |
| `npm run editor:provision -- --email <e> --name "<n>" [--role editor\|operator\|none]` | Create a console account (the only way accounts exist; no public sign-up). Password from `EDITOR_PASSWORD` or a hidden prompt |
| `npm run ingest:run [-- --source <key>]` | The scheduled ingestion job: one Import Run per enabled, unpaused Feed Source (or just `<key>`, e.g. to retry). Exits non-zero if a run failed |

Before committing, run `lint`, `typecheck`, `test`, `build`, and `test:e2e`; all must pass.

### Ports and databases

Docker Compose project `saveora` (`docker-compose.yml`): dev PostgreSQL on `localhost:54320` (db `saveora`, named volume), test PostgreSQL on `localhost:54321` (db `saveora_test`, tmpfs). The e2e app server runs on port 3100. Credentials are local-only (`saveora`/`saveora`).

### Code layout and conventions

- `src/app/` - Next.js routes. Pages import domain behaviour only from a module's public `index.ts` (e.g. `@/modules/catalog`); ESLint forbids importing module internals, `@/db/*`, Drizzle, or `pg` from `src/app`.
- `src/modules/<module>/` - domain modules. `schema.ts` holds that module's Drizzle tables; `index.ts` is the public interface; `fixtures.ts` (optional) holds deterministic dev/test data loaded through the public interface.
- `src/db/` - shared database client (`getDb()`/`closeDb()`), generated migrations, and the seed script. Never edit generated migrations by hand; change a schema, then `npm run db:generate -- --name <change>`. For SQL drizzle-kit can't express (triggers, reference data such as the launch category taxonomy), use `npm run db:generate -- --custom --name <change>` and fill in the empty file.
- Modules: `catalog` (Products, Retailer Offers, categories, editorial changes, importing offers in `imports.ts`, the append-only audit trail (a DB trigger rejects UPDATE/DELETE on `audit_entries`), Price Observations and Deals, promotions and Bundles, discovery and search — see below), `access` (Better Auth, console accounts, roles → permissions in `roles.ts`: `editor`, `operator`) and `ingestion` (Feed Sources, source adapters, Import Runs; depends on `catalog`'s public interface). Modules import each other only through `index.ts`; a function that must join another module's transaction takes a `DbExecutor` (e.g. `recordAuditEntry`). Module functions that need the request take `Headers`; they never import `next/headers`.
- `src/cli/` - operator scripts run with `tsx` (e.g. `provision-editor.ts`).
- Editor console: private routes under `src/app/editor/` (noindex via metadata and `X-Robots-Tag`, never linked from public pages). Every console page and every Server Action calls `requireEditor(permission)` (`src/app/editor/_lib/require-editor.ts`) first; it redirects signed-out users to sign-in, un-enrolled users to `/editor/two-factor`, and answers 403 without the permission. Forms are plain `<form>`s posting to Server Actions via `useActionState` (they work without client JS); errors come back keyed by field name and render through the shared field components (`aria-describedby`, focused error summary). Client components may only `import type` from modules; resolve option lists on the server and pass them as props.
- Only `published`, unexpired Retailer Offers appear on public pages. Manual offers must pass the publication rules in `catalog/editorial.ts` on every save and on publish; imported offers pass the same rules on every Import Run (see below).
- `src/lib/` - small cross-cutting helpers, e.g. `money.ts`.
- Use `GLOSSARY.md` terms (Product, Retailer Offer, Deal, …) in code, UI copy, and tests.
- Money is integer minor units (pence) with a currency (`Money` in `src/lib/money.ts`); never floats. Display with `formatMoney` (Intl, `en-GB`).
- Pages that read the database call `await connection()` (from `next/server`) so they render per request; use `notFound()` for missing records so the response is a real 404.
- Web standards: semantic landmarks and headings, accessible names, visible focus styles, `lang="en-GB"`, a metadata title per page, explicit image dimensions. Target WCAG 2.2 AA.

### Feed ingestion

- Feed Sources are registered in a JSON file: `INGESTION_SOURCES_FILE`, default `config/ingestion-sources.json` (key, name, `enabled`, `adapter`, `mode` `full`/`delta`, advertiser id → retailer slug, partner category → category slug). Ingestion only runs registered, enabled, unpaused sources. Never put credentials in the file; read them from environment variables in the adapter.
- Adapters (`src/modules/ingestion/adapter.ts`) map a feed onto `SourceRecordFields`; `normaliseSourceRecord` validates every source the same way (new condition only, GBP only, valid GTIN, …). Only the `fixture-file` adapter exists (format `saveora-fixture-feed/v1`, see `fixture-feed.ts`); the pilot fixture feed is `src/modules/ingestion/feeds/pilot-feed.json`. No network is approved yet (#3): to add one, write an adapter beside `fixture-feed.ts`, add its `adapter.type` to `config.ts`, and register the source. Never call a real network from tests or seeding.
- An Import Run keys offers by (source key, `advertiserId:merchantProductId`), so re-runs are idempotent; each record is written in its own transaction. A feed that fails as a whole changes nothing and records a failed run; bad records are rejected with reasons (`import_rejections`). Matching uses `assessProductMatch` (exact GTIN or brand + MPN with compatible variant attributes); uncertain matches are attached to the candidate Product flagged for review and never published (ADR 0002). Imported offers get `origin = 'feed'`, `recheck_on` = fetch time + 24 h unless the feed gives an expiry, and are held unpublished with `publication_hold_reasons` when they fail the publication rules or their partner category isn't mapped. An editor's unpublish (`editor_unpublished`) is never undone by an import. Full feeds mark missing offers out of stock (`source_missing_since`).
- Promotions in feeds (fixture fields `voucher_code`, `voucher_discount` (`5.00` or `10%`), `voucher_minimum_spend`, `voucher_eligibility`, `voucher_stackable`, `voucher_terms`, `voucher_expires_at`, `cashback`, `cashback_eligibility`, `cashback_redemption`, `cashback_expires_at`, and `bundle_items: [{ gtin | brand+mpn, quantity }]`) are normalised in `source-record.ts`: eligibility other than an explicit "everyone" term is a restriction (known terms get a label, others keep the feed's words), stackability is only `yes`/`no` when stated, malformed amounts or terms without a code/amount reject the record. Free-text `promotion` stays `purchase_conditions`, shown only as the source's stated terms.
- Delivery in feeds (fixture fields `delivery_regions`, `delivery_excluded_regions`, `delivery_cost`, `delivery_costs: { nation: amount }`, `delivery_restrictions`, `vat_basis`) is normalised in `source-record.ts` into `DeliveryTerms` + `VatBasis` (see Regional delivery): nations neither listed nor excluded stay unknown; `GB` is England, Scotland and Wales, `UK` all four; listing a nation as both, or giving a nation a cost it isn't listed for, rejects the record. Free-text restrictions are kept as stated and read only by the conservative `delivery-restrictions.ts` (unit-tested: "no delivery to …", "… only", UK-wide); text that names a nation narrows GB/UK coverage, any other disagreement makes the nation unknown, and unread text stops the single `delivery_cost` applying (per-nation `delivery_costs` still do). An unrecognised `vat_basis` rejects the record.
- Comparison price provenance: the feed's was price is always kept in `retailer_offers.source_record` (`supplied.record.wasPrice`, with `supplied.provenance.fetchedAt`, feed location and content hashes); it becomes the offer's `comparison_price_*` (source text + observed-at = fetch time, `comparison_price_origin = 'feed'`) only when it is above the current price and the feed supplied promotion terms. It is never evidence for a saving (ADR 0003).
- Scheduling: hosting runs `npm run ingest:run` as a separate scheduled process (e.g. a platform cron job, at least hourly so imported offers are rechecked well within 24 h) with the same `DATABASE_URL`; it never runs inside a web request. Alert on a non-zero exit. Operators inspect runs and pause/resume sources at `/editor/ingestion` (`ingestion:view` / `ingestion:operate`); pause and resume are audited.

### Price Observations and Deals

- Every applied import record (unchanged prices included) and every Editor save of a Retailer Offer records a Price Observation in the same transaction (`catalog/observations.ts`): price, time, and provenance (Feed Source key + Import Run ids, or Editor + audit entry id; an Editor save with no changes is audited as `checked`). Consecutive feed observations of one price by one source no more than 24 h apart are coalesced into one row (first/last time and Import Run). A DB trigger only lets a row's last observation move forward and rejects deleting rows observed within 12 months; never write `price_observations` directly.
- Deal status is derived, never stored or set by an Editor. `catalog/deals.ts` holds the pure rules (`assessOfferPricing`): the current price must have been observed within 24 h (`FRESHNESS_WINDOW_MS`, else `freshness: "stale"` and no claim); the comparison price comes only from the offer's own observation history or an Editor-entered comparison price (`comparison_price_origin = 'editor'`, entered or changed by the Editor) — see ADR 0003; a Deal needs both the Deal Rule's minimum percent and minimum pence. Pure rules take `now` (an injected clock); never read the real time inside them.
- Deal Rules are per category in a versioned JSON file, `DEAL_RULES_FILE` (default `config/deal-rules.json`, format in `catalog/deal-rules.ts`); a subcategory inherits its parent's rule; a category without one has no Deals. Production thresholds are recorded there only after calibration from pilot-feed data with the platform owner: set `"status": "approved"` and give each rule its `calibration` (`approvedBy`, `approvedOn`, `basis`), reviewed in a pull request. `config/deal-rules.provisional.json` holds clearly-labelled PROVISIONAL values for local development (`.env.example`) and tests (Playwright) only.
- Reading: `getProductPage` returns each offer's `pricing` (`freshness`, `lastVerifiedAt`, `currentPriceSince`, `verifiedSaving`, `isDeal`); `listOfferDealStatuses({ productIds?, now? })` returns the same for shopper-visible offers (scope it with `productIds`; it assesses every offer it selects). It is computed on read because it depends on the time and the configured rules. Discovery lists use `searchDeals` (below). The Product page shows savings only for Deals, rendered with `describeComparisonEvidence`.

### Promotions and Bundles

- See ADR 0004. `catalog/promotions.ts` holds the pure rules (`assessCoupon`, `assessOfferPromotions`, injected `now`): a Coupon Code's saving counts only when its reduction is stated, eligibility is `everyone`, the price meets any minimum spend, the offer's price is fresh and it was checked (`last_checked_at`) within 24 h, and — if the price already includes a reduction (a verified saving or a stored comparison price) — stackability is explicitly `yes`. Otherwise it is shown with `notCounted` reasons. Ended coupons/cashback are omitted. Promotions never change `pricing`, Deal status, ranking or the price; Retailer Cashback is never subtracted. Product pages and `DealListing` carry `promotions` (`coupon`, `cashback`, `statedTerms`, `combinedSaving`); the UI labels each type in text (“Coupon Code”, “Retailer Cashback”, “Retailer’s stated terms”, “Bundle”) inside a `role="group"`, before the retailer link.
- Storage: `retailer_offers.coupon` / `cashback` (jsonb, `CouponTerms` / `CashbackTerms`; one of each per offer), set by Editors (offer form fieldsets, validated in `editorial.ts`, audited as `coupon`/`cashback`) or imports (replaced on each Import Run; validated in ingestion, not by the editor rules).
- A Bundle's unit is a Product with rows in `bundle_items` (`bundles.ts`); its offers are the Bundle and compare only with themselves. Editors enter contents on the Product form (`2 × <GTIN or slug>` per line, audited as `bundleItems`); imports resolve `bundle_items` to existing Products and hold the offer until all resolve. No nesting. Product pages show “Bundle contents” for a Bundle and “Bundles that include this product” (never in the item's own offers table).

### Regional delivery and price

- Model (`catalog/delivery.ts`, pure and unit-tested): per launch nation an offer is available (`retailer_offers.delivery_regions`), unavailable (`non_delivery_regions`) or unknown (neither), with a known charge in pence (`delivery_costs` jsonb, 0 = free, only for available nations) or unknown; plus `delivery_restrictions` (source text, shown as stated) and `vat_basis` (`includes`/`excludes`/`not_stated`). Never infer availability or a cost from missing data. Crown Dependencies aren't regions.
- Editors enter it in the offer form's "Delivery by nation" fieldset (a radio group and charge per nation, field names from `deliveryFieldNames`), "Delivery restrictions" and "VAT basis of the price"; validated in `editorial.ts` (at least one nation delivered to; a charge only where it delivers) and audited as `deliveryRegions`/`nonDeliveryRegions`/`deliveryCosts`/`deliveryRestrictions`/`vatBasis`. Imports pass the same rules via `deliveryDraft`.
- Migration 0016: Manual Offers' unticked nations became unavailable (the old form asked for every nation delivered to); imported offers' unlisted nations stay unknown and their single `delivery_cost_minor` became the cost for each listed nation (re-imports re-derive everything).
- The shopper's nation is only ever chosen by them: the `region` GET param (`parseRegion`/`regionHref` in `src/app/_lib/discovery-params.ts`), carried by discovery filters, the search box, Deal cards, Product page breadcrumbs and Bundle links, and the Product page's "Your delivery nation" GET form. Never use IP, geolocation or Accept-Language, and never store it in a cookie (no consent needed). Region variants of Product pages are `noindex, follow`.
- Display: the item price, then the VAT basis only when stated; delivery coverage (`describeDeliveryCoverage`) and known charges (`describeDeliveryCharges`) separately. A delivered total (`assessRegionalOffer`: the price, or the price with a Coupon Code only when its saving counts, plus the charge) appears only with a chosen nation the offer delivers to at a known charge. With a nation chosen, discovery lists only offers confirmed to deliver there (unknown is excluded too); Product pages keep every offer, ordered available → not confirmed ("Delivery to X not confirmed") → unavailable ("Doesn’t deliver to X"), each by price. Delivered totals never change Deal status, verified saving or ranking.

### Discovery and search

- Public routes: `/` (search box, category navigation, a non-personalised feed of recommended Deals), `/search?q=`, `/categories/[slug]` (includes subcategories), `/retailers/[slug]`, `/products/[slug]` (comparison), `/how-we-rank`, `sitemap.xml`, `robots.txt`. Discovery lists show qualifying Deals only; other Retailer Offers appear only on Product pages as priced alternatives. A query that names a Product exactly (GTIN, MPN or exact name) without a Deal in the results shows it under "Matching products", without prices.
- `searchDeals(DealSearch)` (`catalog/discovery.ts`) is the one discovery query: query, category, retailer, price range, minimum verified saving %, availability, delivery region, sort, page (`DEALS_PAGE_SIZE` 12). SQL first narrows shopper-visible offers to Deal candidates (category has a Deal Rule, current price observed within 24 h, a higher earlier observation or Editor comparison price in the lookback window) plus the filters and search terms; only candidates are assessed (`assessOffers`), ranked and paged in memory, so cost grows with current price drops, not catalog size (measured locally: 2,000 offers / ~530 Deals p95 ≈ 20 ms; 10,000 offers / ~2,700 Deals p95 ≈ 95 ms). Extend it by adding a condition to its `conditions` list and a field to `DealListing` (as `promotions`, `bundleContents`, `delivery` and `regional` were); keep filters in SQL. If candidates outgrow a request, materialise Deal status in a read table refreshed by the ingestion job (ADR 0003).
- Search uses PostgreSQL only: `products.search_vector` (generated tsvector: GTIN/MPN and brand weight A, name B, variant values C), `products.search_name` (generated `lower(brand || ' ' || name)`) with btree and `pg_trgm` GIN indexes (extension enabled by migration 0010), and expression indexes for GTIN-14 and upper-case MPN. Relevance tiers (`RELEVANCE_TIERS`): exact identifier, exact name, full text, then partial (every query word matches a token or by trigram word similarity).
- Ranking lives only in `catalog/ranking.ts` (pure, unit-tested): `rankDeals` sorts `relevance` (tier, text score, then recommended), `recommended` (default without a query: 40% verified saving % capped at 50%, 35% freshness falling to 0 over 14 days since the price drop, 25% Merchant Reliability = (published, still-supplied offers checked within 24 h + 1) / (published or held offers + 2) per retailer), `newest` (price drop time) and `saving` (%, then amount). `/how-we-rank` renders those constants; keep its copy in step. Never add affiliate status or commission as an input.
- Page state lives in the URL: `src/app/_lib/discovery-params.ts` parses `q`, `retailer`, `minPrice`, `maxPrice`, `minSaving`, `availability`, `region`, `sort`, `page` leniently (bad prices get field errors) and builds links; filters are a GET form and pagination plain links, so everything works without JavaScript.
- SEO: `SITE_URL` (default `http://localhost:3000`) is the root layout's `metadataBase` and the origin of `sitemap.xml`/`robots.txt`. Category, retailer, `/how-we-rank` and Product pages with at least one shopper-visible offer are indexable with a canonical URL; any query-string variant, `/search`, and Product pages without offers are `noindex, follow`. The sitemap lists indexable pages only; robots.txt disallows `/editor`.
- Product page offers are ordered by price (then retailer name; with a chosen nation, grouped by delivery there first, see Regional delivery) and each links to its approved-domain retailer URL in the same tab: `rel="sponsored noopener"` and "Affiliate link" when the offer has an affiliate URL, otherwise `rel="noopener"` and "Direct retailer link – we don’t earn commission". The validated click-through redirect (#10) will replace these plain links.
- Dev data: `db:seed` also runs `seedDemoDeals` (`ingestion/fixtures.ts`): the `demo-fixture-feed` source (registered in `config/ingestion-sources.json` only, feed `src/modules/ingestion/feeds/demo-feed.json`) is replayed the first time as backdated daily Import Runs at earlier prices (via the `RunOptions.adapter` seam), so Deals appear in several categories with the PROVISIONAL Deal Rules; later seeds just run it again to keep prices verified. Re-run `npm run db:seed` (or `ingest:run`) after 24 h. The e2e suite doesn't load it.

### Testing seam

The primary seam is one system-level acceptance suite in `e2e/`: Playwright drives a production build of the app (`next build && next start`, port 3100) against the isolated test database. `e2e/global-setup.ts` drops and re-migrates the `*_test` database, loads the catalog fixtures and imports the pilot fixture feed, so tests can rely on fixture data. Assert user-observable behaviour (roles, text, status codes, axe WCAG 2.2 AA checks), not internals; tests that need extra data persist it through module public interfaces, never raw SQL. Console tests sign in with `signInAsNewEditor(page)` (`e2e/support/editor.ts`): it provisions a unique editor through `@/modules/access`, signs in, reads the setup key from the enrolment page and answers TOTP codes with `otpauth`. `e2e/support/console.ts` drives the Product and Retailer Offer forms (`fillDelivery` for the per-nation delivery fieldset). Ingestion tests use the Feed Sources in `e2e/fixtures/ingestion-sources.json` (Playwright sets `INGESTION_SOURCES_FILE` for the runner and the app), one source per test: write the feed with `writeFeed(key, records)` from `e2e/support/feeds.ts` (files land in the git-ignored `e2e/.feeds/`), then call `runFeedSource(key)` from `@/modules/ingestion`. `signInAsNewEditor(page, "operator")` signs in an Operator. To seed Price Observation history, run a feed at past times with the injected clock: `runFeedSource(key, { now: pastDate })` (the fetch time, observation time and the publication rules' "today"); keep runs chronological and at most 24 h apart for a continuous history (`observeDaily` in `e2e/deals.spec.ts`, or `importPriceHistory(key, [{ record, wasPrice, price, droppedDaysAgo }])` in `e2e/support/feeds.ts`, which makes Deals in one call). `FeedRecord` accepts the promotion and `bundle_items` fields; list a Bundle's items before the Bundle in the same feed (`e2e/promotions.spec.ts`). Retailer pages list every Deal of a retailer, so only `e2e/search.spec.ts` creates Deals at Canny Outfitters. Discovery tests give their records a unique one-word brand and search for it (`searchFor`, `openListedProduct` in `e2e/support/search.ts`) so parallel tests never see each other's Deals; a describe that shares one seeded catalogue uses `test.describe.configure({ mode: "default" })` and a `beforeAll`. Playwright sets a fixed test-only `BETTER_AUTH_SECRET`. Vitest unit tests are only for non-trivial pure logic where they give materially faster feedback. Write the failing acceptance test first.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
