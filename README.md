# Customer MDM Starter for 74Software

A developer starting point for a customer master-data hub: one shared customer identity across Salesforce Axway, Salesforce SBS and Workday, with explainable matching and business approvals.

**Prototype only. Use synthetic data in an isolated sandbox.** The persona selector is not authentication, outbound integrations are simulated, and this code is not a production security boundary. Read [production readiness](docs/production-readiness.md) before adapting or deploying it.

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
- Draft onboarding, quality scores, merge review, change history and simulated integration events.
- React/Vite/Material UI frontend and Node/Express/TypeScript API.
- PostgreSQL schema, reference data, quality and audit triggers.
- Optional Snowflake mirror/analytics examples and an App Runtime v2 manifest to configure.

The broader foundation also includes product management, hierarchy and AI UI/API modules. These are optional, not requirements of the customer matching flow. AI requires separate Snowflake setup and can incur usage charges; the starter does not provision it automatically.

## Repository layout

```text
mdm-ui/      React business screens and configuration-driven branding
mdm-api/     Express business actions and database access
postgres/    Transactional model, reference data, quality and audit logic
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

For application startup, configure a new sandbox database using [INSTALL.md](INSTALL.md). Never point reset scripts at a shared or production database. No existing Snowflake account, credentials, private client correspondence or deployed demo endpoint is included.

## Build approach

Start with business actions and acceptance examples, not a generic screen generator. Keep matching rules independent of the UI, persist decisions transactionally, and separate operational writes in Postgres from replicated analytical reads in Snowflake. Use human approval where the business requires it; do not substitute an LLM for the agreed cascade.

This is customer-owned application development, not a packaged MDM subscription. The adopting team remains responsible for engineering review, integration, access control, testing, upgrades and operations.

## Provenance and reuse

This is an independent adaptation with its own history, not a synchronised fork. See [PROVENANCE.md](PROVENANCE.md) for the local source snapshot and the unverified upstream licensing terms. Public visibility alone does not grant an open-source licence.
