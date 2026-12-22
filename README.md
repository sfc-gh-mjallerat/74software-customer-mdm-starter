# Customer MDM on Snowflake Postgres - Starter for 74Software

This starter demonstrates how to build a customer MDM application on **Snowflake Postgres**, with the web interface and API hosted on **Snowflake App Runtime**. It provides a starting point for one shared customer identity across Salesforce Axway, Salesforce SBS and Workday, with explainable matching and business approvals.

**Prototype only. Use synthetic data in an isolated sandbox.** The persona selector is not authentication, outbound integrations are simulated, and this code is not a production security boundary. Read [production readiness](docs/production-readiness.md) before adapting or deploying it.

## Target architecture

- **Snowflake Postgres** is the transactional database: source accounts, Golden IDs, approval decisions, workflows and audit history are stored here.
- **Snowflake App Runtime** hosts the React web interface and Express business API, which connects to Snowflake Postgres.
- **Optional mirroring into Snowflake** makes the operational data available for analytical views and separately configured AI features. These are not required for the core matching and approval flows.

```text
React UI + Express API on Snowflake App Runtime
    -> Snowflake Postgres (transactional MDM records and workflows)
        -> optional mirroring -> Snowflake analytics and AI
```

**Provision the Snowflake Postgres instance separately.** The repository supplies schema/setup scripts and an App Runtime manifest to configure; it does not automatically create the instance or its network access. The end-to-end installation in a new customer account has not yet been validated.

Local PostgreSQL is an optional development alternative, not the target hosted architecture. Running the UI/API on a laptop can also use a Snowflake Postgres sandbox; local application hosting does not require a local database.

## Start here

1. Read the [business requirements](docs/requirements.md): requested behaviour, prototype choices and open decisions are separated.
2. Follow [INSTALL.md](INSTALL.md) for a local sandbox and the App Runtime handoff.
3. Explore the [architecture and code map](docs/architecture.md).
4. Run the [acceptance scenarios](docs/acceptance-scenarios.md) on a disposable database.
5. Check [validation status](docs/validation.md) and [provenance](PROVENANCE.md).

## What is included

- DUNS -> VAT -> registration number -> account-name matching, using 100/80/80/20 business labels (not a weighted sum).
- Automatic linking on a DUNS match; Finance LINK/CREATE decisions for lower-confidence matches.
- An independent `GR-...` identifier and source-system cross-references.
- Field-owned change approvals: Finance for Account Name, Sales for Company Size.
- Draft onboarding, quality scores, change history and simulated integration events.
- Match & Merge with duplicate clusters, per-criterion match explanations, a survivorship preview, field locks, merge history and unmerge.
- Optional Delpha enrichment through its MCP server (LinkedIn company page, ultimate parent). Suggestions become change requests for the field owner; nothing is written directly. Disabled when no key is configured.
- Command Center dashboard and shared page headers across the UI.
- React/Vite/Material UI frontend and Node/Express/TypeScript API.
- Transactional schema for Snowflake Postgres, with reference data, quality and audit triggers.
- Optional Snowflake mirror/analytics examples and an App Runtime v2 manifest to configure.

The broader foundation also includes product management, hierarchy and AI UI/API modules. These are optional, not requirements of the customer matching flow. AI requires separate Snowflake setup and can incur usage charges; the starter does not provision it automatically.

## Repository layout

```text
mdm-ui/      React business screens and configuration-driven branding
mdm-api/     Express business actions and database access
postgres/    Snowflake Postgres schema, reference data, quality and audit logic
snowflake/   Optional mirror and analytics examples; not automatic setup
scripts/     Guarded database setup and public-content checks
data/        Neutral configuration and synthetic personas
tests/       Isolated matching and field-routing tests
docs/        Requirements, architecture, acceptance and production backlog
app.yml      Sandbox App Runtime manifest; replace REPLACE_ME values
```

## Local checks (no database required)

Node.js 22.12+ and npm are required.

```bash
npm run bootstrap
npm test
npm run build
npm run check:public
```

For application startup, configure a new Snowflake Postgres sandbox using [INSTALL.md](INSTALL.md), or use the optional local PostgreSQL development path. Never point reset scripts at a shared or production database. No existing Snowflake account, credentials, private client correspondence or deployed demo endpoint is included.

## Build approach

Start with business actions and acceptance examples, not a generic screen generator. Keep matching rules independent of the UI, persist decisions transactionally, and separate operational writes in Snowflake Postgres from replicated analytical reads in Snowflake. Use human approval where the business requires it; do not substitute an LLM for the agreed cascade.

This is customer-owned application development, not a packaged MDM subscription. The adopting team remains responsible for engineering review, integration, access control, testing, upgrades and operations.

## Provenance and reuse

This is an independent adaptation with its own history, not a synchronised fork. See [PROVENANCE.md](PROVENANCE.md) for the local source snapshot and the unverified upstream licensing terms. Public visibility alone does not grant an open-source licence.
