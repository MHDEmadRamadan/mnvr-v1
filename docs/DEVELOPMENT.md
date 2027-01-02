# Working on DevicePulse

## First time

You need Node 22 or 24, Docker, and the PostgreSQL client `psql`. Optional: [gitleaks](https://github.com/gitleaks/gitleaks) and [Semgrep](https://semgrep.dev) for the two scans marked below.

```bash
npm ci
npx playwright install chromium   # once, for the browser tests
npm run db:start                  # local Supabase; the first start downloads images
npm run db:fresh                  # empty local database + every migration + invented records
```

Test accounts, in the local database only: `test.admin@`, `test.tech1@` and `test.tech2@example.invalid`. The password is in `scripts/tooling/local-env.mjs`.

## Before every push

`npm run verify` takes about half a minute and needs no database. Before a pull request, run `npm run verify:full` (about four minutes). Both keep going after a failure, print one table, and write logs to `test-results/verify`.

## Commands

| Command | What it does | Needs |
|---|---|---|
| `npm run lint`, `typecheck`, `test` | Code rules (no more than today's 14 warnings), types, unit tests. New `src/**/*.test.ts` files are picked up by themselves | |
| `npm run test:coverage` | Unit tests with coverage of `src/lib` | |
| `npm run check:unused` | Unused files and packages | |
| `npm run db:check` | Migration names, rollback files, unsafe statements. Add `-- --all` for the older ones | |
| `npm run security:deps` | Known vulnerabilities. Accepted ones have a reason and a review date in `scripts/tooling/audit.mjs` | internet |
| `npm run security:secrets` | Secrets in every commit of the current branch | gitleaks |
| `npm run security:code` | This project's own code rules, in `.semgrep/` | Semgrep |
| `npm run db:start`, `db:stop` | Start or stop the local Supabase | Docker |
| `npm run db:fresh` | Rebuild the local database. Loads records before the last migrations, to prove they work on existing data | db |
| `npm run db:lint` | Errors inside database functions, and Supabase's security advice | db |
| `npm run security:sql` | Rules every table and function must follow, and what each role may do | db |
| `npm run e2e` | Every page for a visitor, a technician and an admin; accessibility in light and dark; page weight | db |
| `npm run e2e:lifecycle` | One visit from report through Monitoring, Resolved, Closed and reopening. Adds records, so run it on a fresh database | db |
| `npm run e2e:visual` | Compares the main screens with the reference pictures | db |
| `npm run e2e:visual:update` | Accepts a wanted design change. Run it after `db:fresh`, and look at the new pictures before you commit them | db |
| `npm run analyze` | Shows what makes the JavaScript big | |

"db" means the local Supabase is running.

## Safety

- These commands only use the local Supabase. They stop if an address is not on this machine, they never read `.env.local`, and the browser tests fail if a page contacts a hosted project.
- `db:fresh` stops if the local database holds devices that are not test data. `-- --force` erases them anyway.
- Never add `--remote` to a Supabase command in a script.

Health check, server log and error reports: see [MONITORING.md](MONITORING.md).

## Adding a migration

1. Add `supabase/migrations/<14 digits>_<name>.sql` and `supabase/rollbacks/<same name>.rollback.sql`.
2. Run `npm run db:check`, `npm run db:fresh`, `npm run db:lint` and `npm run security:sql`.
3. If squawk reports a statement you have thought about and want to keep, put `-- squawk-ignore <rule>` above it with the reason.

## Automatic checks on GitHub

`.github/workflows/checks.yml` runs the same commands. It runs on every pull request whose branch contains the file, and on `main`. It holds no secrets and cannot deploy. `.github/workflows/codeql.yml` runs CodeQL, GitHub's own code scanner.

## Vercel previews

A preview may only use the Test database. `scripts/tooling/check-deploy-env.mjs` runs before each build and stops a preview whose Supabase address or keys belong to another project. It does nothing for local and Production builds.
