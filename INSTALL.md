# Installation and handoff

## Safety and prerequisites

This starter requires Node.js 22.12+ and npm. The core transactional demo needs an **empty, disposable PostgreSQL database**, not a Snowflake warehouse. PostgreSQL must support `uuid-ossp`, `pg_trgm` and `ltree`; PostgreSQL 17 matches the original prototype target.

Use only invented data. App personas are selectable and not tied to authenticated identity. Do not expose the local server publicly. Cloud resources and optional AI can incur charges. Nothing in the local validation commands creates a cloud resource.

## 1. Install packages

From the repository root:

```bash
npm run bootstrap
npm test
npm run build
```

## 2. Configure a new sandbox

Copy `.env.example` to `.env` locally and populate the PostgreSQL settings using your own sandbox credentials. Do not commit the populated file or paste credentials into tickets or chat.

`DEMO_MODE=true` is required to start. `DEMO_CUSTOMER=neutral` selects the supplied configuration. `ALLOW_DEMO_RESET=false` keeps the UI reset endpoint disabled. Node loads the root `.env` through the npm scripts; it is not executed as shell code.

Provision the database separately using your approved PostgreSQL/Snowflake Postgres process. This repository does not create an instance or change any network policy automatically. For remote connections, TLS certificate verification is enabled; use a trusted CA configuration rather than disabling verification.

The prototype database routes retain mixed RLS/session-context behaviour. If you use a restricted runtime role, some screens may need code changes before they work. Do not solve that by using privileged database credentials with real data. See [production readiness](docs/production-readiness.md).

## 3. Initialise schema, then opt into seed data

```bash
npm run db:init
```

This refuses a database already containing `mdm.customer`. It runs core schema, audit triggers, reference data, demonstration user policies, governance tables and quality rules in one transaction. It does **not** load source accounts automatically.

Only on your disposable sandbox:

```bash
npm run db:reset -- --confirm-reset
```

**Destructive:** replaces MDM customer/process demo data. Stop concurrent app activity first. This command is not a migration strategy and must never run against production. No automatic seed/reset occurs at app startup.

Database scripts do not create a production role hierarchy. Runtime role privileges, RLS enforcement and transaction-local user context must be designed together before real use.

## 4. Start locally

In separate terminals, from the repository root:

```bash
npm run dev:api
npm run dev:ui
```

UI: `http://localhost:3000`; API: `http://localhost:3001`. Vite proxies `/api` to the API. If those ports are already in use, choose free ports and update `UI_ORIGIN` and the proxy together.

Use the fictional personas to walk through Intake, Change Approvals, Golden Records, Workflows and Data Quality. The banner labels the app as a synthetic-data demo. Any Salesforce/Workday event is simulated.

## 5. Optional Snowflake analytics

Read `snowflake/README.md`. Mirroring and view scripts are optional administrator-reviewed examples, not part of `db:init`. The mirror target database must be new. Confirm feature availability, privileges, source database, network prerequisites and expected cost in your own environment. A one-minute refresh setting is not a freshness or availability guarantee.

The retained Analyst/Agent/remediation modules require separate configuration and provisioning. Their objects are not created by the starter. Core matching and approvals do not need them.

## 6. Snowflake App Runtime sandbox deployment

`app.yml` uses version 2. Use a Snowflake CLI release that understands it; `snow app deploy --help` should expose `--target`.

Before deploying:

1. Review every `REPLACE_ME` value in `app.yml`: warehouse, build EAI, Postgres EAI, secret and host.
2. Provision an isolated Postgres instance/database and initialise it as above.
3. Have an administrator configure the build/package-download access and restricted runtime access to the Postgres endpoint. Review Postgres ingress separately.
4. Create a Snowflake password secret for your sandbox credentials through an approved secure workflow. Keep `PG_CREDENTIALS` as the mount name, because `db.ts` reads that directory.
5. Set the database, schema and application ownership role for your environment; verify access grants without using ACCOUNTADMIN as the application role.
6. Keep `DEMO_MODE=true`, disable reset, use synthetic data only and restrict access to authorised demo viewers. App Runtime SSO does not fix the selectable-persona authorization gap.
7. Run local checks and review the upload ignore list. Confirm the target connection is your own sandbox before any deployment.

Then use the CLI from this directory with your explicitly selected connection and role:

```bash
snow app deploy --connection YOUR_SANDBOX_CONNECTION --role YOUR_APP_ROLE
```

This command builds and deploys billable resources. It was **not executed** when preparing this starter. The manifest is a handoff template, not a claim of successful deployment in your account. Configure optional analytics/AI independently.

## Customisation

Edit `data/neutral/config.json` or add your own configuration directory and set `DEMO_CUSTOMER`. Change branding and labels independently from business rules. If changing demo personas, update both configuration and `postgres/004_rbac.sql` consistently. Keep source-system values stable until you update the API contracts, fixtures and analytics together.

Before sharing a fork: read `PROVENANCE.md`, run `npm run check:public`, inspect the full staged file list/diff and complete a proper secret scan. The built-in check is heuristic and not a security certification.
