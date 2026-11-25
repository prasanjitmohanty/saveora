# Deployment, Migrations, and Rollback Runbook

## Environment Separation

- **Staging** and **Production** run on separate application instances, separate managed PostgreSQL databases (`DATABASE_URL`), separate `BETTER_AUTH_SECRET` values, separate `SITE_URL` / `BETTER_AUTH_URL` origins, and independent cron schedules.
- Staging uses `X-Robots-Tag: noindex, nofollow` at the edge/proxy so staging URLs are never indexed.
- Never share database credentials, session secrets, or affiliate tracking credentials between staging and production.

## Automated Pre-Deploy Gate

Every release runs the pre-deploy check before building or promoting an artefact:

```sh
npm run predeploy   # lint + typecheck + vitest unit tests + production next build
npm run test:e2e    # full Playwright acceptance suite against isolated test PostgreSQL
```

A release is blocked if any check exits non-zero.

## Backward-Compatible Migrations (Expand-and-Contract)

1. Generate migrations via `npm run db:generate -- --name <change>` (never hand-edit generated files).
2. Keep every migration backward-compatible with the currently running release so zero-downtime deploys and rollbacks work:
   - **Expand**: add new nullable columns, columns with defaults, new tables, or new indexes first.
   - **Deploy**: roll out application code that reads/writes the new schema while tolerating previous rows.
   - **Contract**: drop obsolete columns or constraints only in a subsequent release after rollback is no longer needed.
3. Run `npm run db:migrate` against staging first, verify `/api/health` and core flows, then apply to production.

## Independent Ingestion Pause

Feed ingestion can be paused independently of web deployments at any time:

- **Console UI**: Operator signs in at `/editor/ingestion` and pauses the affected Feed Source (recorded in `audit_entries`).
- **CLI**: `npm run ingest:pause -- --source <key>` (resume with `--resume`).
- Pausing stops new Import Runs without taking down public pages or `/go/[offerId]`.

## Rollback Procedure

1. If a bad release degrades `/api/health`, search latency, or click-through redirects:
   - Pause scheduled ingestion (`npm run ingest:pause -- --source <key>`) if the regression affects imports.
   - Re-deploy the previous known-good container/build artefact (safe because migrations follow expand-and-contract).
   - Verify `GET /api/health` returns `200` (`firstParty.database === "ok"`), `/` renders Deals, and `/go/<offerId>` returns `302`.
2. Rehearse rollback on staging before every major schema change and before public launch.
