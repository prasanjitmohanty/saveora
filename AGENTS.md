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
cp .env.example .env        # DATABASE_URL, TEST_DATABASE_URL, BETTER_AUTH_URL, BETTER_AUTH_SECRET (openssl rand -base64 32), DEAL_RULES_FILE
npm run db:up && npm run db:migrate && npm run db:seed   # seed also imports the pilot fixture feed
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
| `npm run db:seed` | Idempotently load deterministic fixtures into `DATABASE_URL`, then import the pilot fixture feed |
| `npm run editor:provision -- --email <e> --name "<n>" [--role editor\|operator\|none]` | Create a console account (the only way accounts exist; no public sign-up). Password from `EDITOR_PASSWORD` or a hidden prompt |
| `npm run ingest:run [-- --source <key>]` | The scheduled ingestion job: one Import Run per enabled, unpaused Feed Source (or just `<key>`, e.g. to retry). Exits non-zero if a run failed |

Before committing, run `lint`, `typecheck`, `test`, `build`, and `test:e2e`; all must pass.

### Ports and databases

Docker Compose project `saveora` (`docker-compose.yml`): dev PostgreSQL on `localhost:54320` (db `saveora`, named volume), test PostgreSQL on `localhost:54321` (db `saveora_test`, tmpfs). The e2e app server runs on port 3100. Credentials are local-only (`saveora`/`saveora`).

### Code layout and conventions

- `src/app/` - Next.js routes. Pages import domain behaviour only from a module's public `index.ts` (e.g. `@/modules/catalog`); ESLint forbids importing module internals, `@/db/*`, Drizzle, or `pg` from `src/app`.
- `src/modules/<module>/` - domain modules. `schema.ts` holds that module's Drizzle tables; `index.ts` is the public interface; `fixtures.ts` (optional) holds deterministic dev/test data loaded through the public interface.
- `src/db/` - shared database client (`getDb()`/`closeDb()`), generated migrations, and the seed script. Never edit generated migrations by hand; change a schema, then `npm run db:generate -- --name <change>`. For SQL drizzle-kit can't express (triggers, reference data such as the launch category taxonomy), use `npm run db:generate -- --custom --name <change>` and fill in the empty file.
- Modules: `catalog` (Products, Retailer Offers, categories, editorial changes, importing offers in `imports.ts`, the append-only audit trail (a DB trigger rejects UPDATE/DELETE on `audit_entries`), Price Observations and Deals — see below), `access` (Better Auth, console accounts, roles → permissions in `roles.ts`: `editor`, `operator`) and `ingestion` (Feed Sources, source adapters, Import Runs; depends on `catalog`'s public interface). Modules import each other only through `index.ts`; a function that must join another module's transaction takes a `DbExecutor` (e.g. `recordAuditEntry`). Module functions that need the request take `Headers`; they never import `next/headers`.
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
- Comparison price provenance: the feed's was price is always kept in `retailer_offers.source_record` (`supplied.record.wasPrice`, with `supplied.provenance.fetchedAt`, feed location and content hashes); it becomes the offer's `comparison_price_*` (source text + observed-at = fetch time, `comparison_price_origin = 'feed'`) only when it is above the current price and the feed supplied promotion terms. It is never evidence for a saving (ADR 0003).
- Scheduling: hosting runs `npm run ingest:run` as a separate scheduled process (e.g. a platform cron job, at least hourly so imported offers are rechecked well within 24 h) with the same `DATABASE_URL`; it never runs inside a web request. Alert on a non-zero exit. Operators inspect runs and pause/resume sources at `/editor/ingestion` (`ingestion:view` / `ingestion:operate`); pause and resume are audited.

### Price Observations and Deals

- Every applied import record (unchanged prices included) and every Editor save of a Retailer Offer records a Price Observation in the same transaction (`catalog/observations.ts`): price, time, and provenance (Feed Source key + Import Run ids, or Editor + audit entry id; an Editor save with no changes is audited as `checked`). Consecutive feed observations of one price by one source no more than 24 h apart are coalesced into one row (first/last time and Import Run). A DB trigger only lets a row's last observation move forward and rejects deleting rows observed within 12 months; never write `price_observations` directly.
- Deal status is derived, never stored or set by an Editor. `catalog/deals.ts` holds the pure rules (`assessOfferPricing`): the current price must have been observed within 24 h (`FRESHNESS_WINDOW_MS`, else `freshness: "stale"` and no claim); the comparison price comes only from the offer's own observation history or an Editor-entered comparison price (`comparison_price_origin = 'editor'`, entered or changed by the Editor) — see ADR 0003; a Deal needs both the Deal Rule's minimum percent and minimum pence. Pure rules take `now` (an injected clock); never read the real time inside them.
- Deal Rules are per category in a versioned JSON file, `DEAL_RULES_FILE` (default `config/deal-rules.json`, format in `catalog/deal-rules.ts`); a subcategory inherits its parent's rule; a category without one has no Deals. Production thresholds are recorded there only after calibration from pilot-feed data with the platform owner: set `"status": "approved"` and give each rule its `calibration` (`approvedBy`, `approvedOn`, `basis`), reviewed in a pull request. `config/deal-rules.provisional.json` holds clearly-labelled PROVISIONAL values for local development (`.env.example`) and tests (Playwright) only.
- Reading: `getProductPage` returns each offer's `pricing` (`freshness`, `lastVerifiedAt`, `verifiedSaving`, `isDeal`); `listOfferDealStatuses({ productIds?, now? })` returns the same for every shopper-visible offer, for discovery (filter on `isDeal`, sort by `verifiedSaving`, treat `stale` offers as unverified). It is computed on read because it depends on the time and the configured rules. The Product page shows savings only for Deals, rendered with `describeComparisonEvidence`.

### Testing seam

The primary seam is one system-level acceptance suite in `e2e/`: Playwright drives a production build of the app (`next build && next start`, port 3100) against the isolated test database. `e2e/global-setup.ts` drops and re-migrates the `*_test` database, loads the catalog fixtures and imports the pilot fixture feed, so tests can rely on fixture data. Assert user-observable behaviour (roles, text, status codes, axe WCAG 2.2 AA checks), not internals; tests that need extra data persist it through module public interfaces, never raw SQL. Console tests sign in with `signInAsNewEditor(page)` (`e2e/support/editor.ts`): it provisions a unique editor through `@/modules/access`, signs in, reads the setup key from the enrolment page and answers TOTP codes with `otpauth`. `e2e/support/console.ts` drives the Product and Retailer Offer forms. Ingestion tests use the Feed Sources in `e2e/fixtures/ingestion-sources.json` (Playwright sets `INGESTION_SOURCES_FILE` for the runner and the app), one source per test: write the feed with `writeFeed(key, records)` from `e2e/support/feeds.ts` (files land in the git-ignored `e2e/.feeds/`), then call `runFeedSource(key)` from `@/modules/ingestion`. `signInAsNewEditor(page, "operator")` signs in an Operator. To seed Price Observation history, run a feed at past times with the injected clock: `runFeedSource(key, { now: pastDate })` (the fetch time, observation time and the publication rules' "today"); keep runs chronological and at most 24 h apart for a continuous history (`observeDaily` in `e2e/deals.spec.ts`). Playwright sets a fixed test-only `BETTER_AUTH_SECRET`. Vitest unit tests are only for non-trivial pure logic where they give materially faster feedback. Write the failing acceptance test first.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
