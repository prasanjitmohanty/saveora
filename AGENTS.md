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
cp .env.example .env        # DATABASE_URL, TEST_DATABASE_URL, BETTER_AUTH_URL, BETTER_AUTH_SECRET (openssl rand -base64 32)
npm run db:up && npm run db:migrate && npm run db:seed
npm run editor:provision -- --email you@example.com --name "Your Name"   # prompts for a password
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
| `npm run db:seed` | Idempotently load deterministic fixtures into `DATABASE_URL` |
| `npm run editor:provision -- --email <e> --name "<n>" [--role editor\|none]` | Create an editor account (the only way accounts exist; no public sign-up). Password from `EDITOR_PASSWORD` or a hidden prompt |

Before committing, run `lint`, `typecheck`, `test`, `build`, and `test:e2e`; all must pass.

### Ports and databases

Docker Compose project `saveora` (`docker-compose.yml`): dev PostgreSQL on `localhost:54320` (db `saveora`, named volume), test PostgreSQL on `localhost:54321` (db `saveora_test`, tmpfs). The e2e app server runs on port 3100. Credentials are local-only (`saveora`/`saveora`).

### Code layout and conventions

- `src/app/` - Next.js routes. Pages import domain behaviour only from a module's public `index.ts` (e.g. `@/modules/catalog`); ESLint forbids importing module internals, `@/db/*`, Drizzle, or `pg` from `src/app`.
- `src/modules/<module>/` - domain modules. `schema.ts` holds that module's Drizzle tables; `index.ts` is the public interface; `fixtures.ts` (optional) holds deterministic dev/test data loaded through the public interface.
- `src/db/` - shared database client (`getDb()`/`closeDb()`), generated migrations, and the seed script. Never edit generated migrations by hand; change a schema, then `npm run db:generate -- --name <change>`. For SQL drizzle-kit can't express (triggers, reference data such as the launch category taxonomy), use `npm run db:generate -- --custom --name <change>` and fill in the empty file.
- Modules: `catalog` (Products, Retailer Offers, categories, editorial changes and the append-only audit trail; a DB trigger rejects UPDATE/DELETE on `audit_entries`) and `access` (Better Auth, editor accounts, roles → permissions in `roles.ts`). Module functions that need the request take `Headers`; they never import `next/headers`.
- `src/cli/` - operator scripts run with `tsx` (e.g. `provision-editor.ts`).
- Editor console: private routes under `src/app/editor/` (noindex via metadata and `X-Robots-Tag`, never linked from public pages). Every console page and every Server Action calls `requireEditor(permission)` (`src/app/editor/_lib/require-editor.ts`) first; it redirects signed-out users to sign-in, un-enrolled users to `/editor/two-factor`, and answers 403 without the permission. Forms are plain `<form>`s posting to Server Actions via `useActionState` (they work without client JS); errors come back keyed by field name and render through the shared field components (`aria-describedby`, focused error summary). Client components may only `import type` from modules; resolve option lists on the server and pass them as props.
- Only `published`, unexpired Retailer Offers appear on public pages. Manual offers must pass the publication rules in `catalog/editorial.ts` on every save and on publish.
- `src/lib/` - small cross-cutting helpers, e.g. `money.ts`.
- Use `GLOSSARY.md` terms (Product, Retailer Offer, Deal, …) in code, UI copy, and tests.
- Money is integer minor units (pence) with a currency (`Money` in `src/lib/money.ts`); never floats. Display with `formatMoney` (Intl, `en-GB`).
- Pages that read the database call `await connection()` (from `next/server`) so they render per request; use `notFound()` for missing records so the response is a real 404.
- Web standards: semantic landmarks and headings, accessible names, visible focus styles, `lang="en-GB"`, a metadata title per page, explicit image dimensions. Target WCAG 2.2 AA.

### Testing seam

The primary seam is one system-level acceptance suite in `e2e/`: Playwright drives a production build of the app (`next build && next start`, port 3100) against the isolated test database. `e2e/global-setup.ts` drops and re-migrates the `*_test` database and loads the catalog fixtures, so tests can rely on fixture data. Assert user-observable behaviour (roles, text, status codes, axe WCAG 2.2 AA checks), not internals; tests that need extra data persist it through module public interfaces, never raw SQL. Console tests sign in with `signInAsNewEditor(page)` (`e2e/support/editor.ts`): it provisions a unique editor through `@/modules/access`, signs in, reads the setup key from the enrolment page and answers TOTP codes with `otpauth`. `e2e/support/console.ts` drives the Product and Retailer Offer forms. Playwright sets a fixed test-only `BETTER_AUTH_SECRET`. Vitest unit tests are only for non-trivial pure logic where they give materially faster feedback. Write the failing acceptance test first.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
