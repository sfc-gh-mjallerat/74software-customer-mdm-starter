# Architecture and developer map

## Target: Snowflake Postgres + Snowflake App Runtime

**Snowflake Postgres is the transactional foundation of this application.** Snowflake App Runtime hosts the React UI and Express API; it does not replace the database. Optional mirroring makes operational records available in Snowflake for analytics and separately configured AI features.

The repository includes application code, a transactional schema and deployment examples. Provisioning the Snowflake Postgres instance, network access and credentials remains a separate setup step. The supplied App Runtime manifest is a template, not a preconfigured deployment in the adopting team's account.

## Separate operational writes from analytical reads

```text
Salesforce Axway / SBS (simulated input forms today)
    -> REST API -> matching / approval / onboarding actions
                  -> Snowflake Postgres: mdm schema
                     -> audit + sync_event (SIMULATED)
                     -> optional mirror -> Snowflake analytical views

Future integration worker -> real Salesforce / Workday delivery
React UI + Express API -> Snowflake App Runtime (sandbox manifest supplied)
```

An approval should not wait for analytical replication. Snowflake Postgres holds transactional state. Mirrored Snowflake data supports analytics and optional AI, with asynchronous freshness rather than a guaranteed sub-minute SLA.

## Local development versus hosted deployment

During development, the UI/API may run locally while connecting to a Snowflake Postgres sandbox. A local PostgreSQL database with the required extensions is an optional alternative for exercising transactional code, not the target hosted architecture. It does not exercise Snowflake Postgres provisioning or the optional Snowflake mirror.

For hosted deployment, configure the App Runtime service to connect to your separately provisioned Snowflake Postgres instance. No automatic migration from a local development database is included.

## Transactional model in Snowflake Postgres

- `mdm.customer`: one source account per `(source_system, source_id)`, carrying a shared `golden_id`.
- `mdm.intake_request`: original payload, cascade evidence, proposed candidate and Finance decision.
- `mdm.change_request`: field ownership, old/new values, requester and decision metadata.
- `mdm.workflow_instance` / `workflow_step_log`: lifecycle progress.
- `mdm.match_candidate` / `merge_history`: historical reconciliation.
- `mdm.dq_rule` / `dq_result`: quality rules and explanations.
- `mdm.audit_log`: persisted record changes.
- `mdm.sync_event`: simulated outbound events, not delivery acknowledgements.
- Reference tables: countries, lifecycle stages, transitions and dynamic attributes.

The prototype does not have a fully authoritative canonical-entity table separate from source rows. Golden Record endpoints derive a consolidated representation, and their survivorship rules are not uniform. Resolve this before production.

## Code entry points

| Module | Responsibility |
|---|---|
| `mdm-api/src/cascade.ts` | Ordered rules, normalisation and candidate selection |
| `mdm-api/src/routes/axway.ts` | Intake, Finance LINK/CREATE, field routing, decisions, sync log and middleware reads |
| `mdm-api/src/routes/customers.ts` | Source-record editing; some hub edits become requests |
| `mdm-api/src/routes/matches.ts` | Stock scan, interactive merge and optional AI enrichment |
| `mdm-api/src/routes/workflows.ts` | Lifecycle progression and transaction rollback |
| `postgres/006_axway_governance.sql` | Golden ID sequence and business process tables |
| `postgres/007_dq_single_score.sql` | Quality calculation and transition checks |
| `mdm-ui/src/pages/Intake.tsx` | Incoming account evidence and Finance decisions |
| `mdm-ui/src/pages/Approvals.tsx` | Change requests and simulated exchange log |
| `data/neutral/config.json` | Branding and synthetic personas |

## Logic followed

1. Express requirements as input/action/outcome scenarios.
2. Implement the deterministic cascade independently of the UI.
3. Persist pending decisions instead of overwriting approved data.
4. Commit related business changes and event records together where transaction wrappers exist.
5. Build screens around the actions and their evidence.
6. Replicate operational data for reporting separately.
7. Treat connectors, authenticated identity and operational resilience as explicit production work.

Transactions are used in intake/decision and workflow progression paths; this is not a claim that every inherited route is correctly transactional or concurrency-safe. See the production backlog.

## Optional modules

The product catalogue and hierarchy are retained as reusable examples. AI remediation, Analyst and Agent routes require separately configured Snowflake objects and credentials. Do not use AI enrichment to override the required customer cascade without an explicit policy decision. The optional Snowflake scripts cover mirroring and views only; they do not provision an agent, semantic model or production regional policy.
