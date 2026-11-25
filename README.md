# Saveora

Helps UK shoppers discover retailer offers that qualify as worthwhile deals. See `GLOSSARY.md` for domain language.

## Getting started

Requires Node 24 (`nvm use`) and Docker.

```sh
npm install
cp .env.example .env        # then set BETTER_AUTH_SECRET
npm run db:up && npm run db:migrate && npm run db:seed
npm run dev
```

Open http://localhost:3000 and follow a Product link. Editors manage Retailer Offers at http://localhost:3000/editor after an account is provisioned with `npm run editor:provision`.

See the **Development** section of `AGENTS.md` for all commands, ports, conventions, and the testing approach.
