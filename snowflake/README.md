# Optional analytical layer

The core demo reads/writes PostgreSQL and does not need these scripts.

- `000_mirror.sql`: optional Snowflake Postgres mirror into `MDM_STARTER_MIRROR`.
- `001_mirror_analytics.sql`: analytical views in `MDM_STARTER.MDM_ANALYTICS` over `$LIVE` mirror companions.

These are adapted examples, not executed or compiled during local starter validation. A destination account, instance, mirror tables and privileges do not exist as part of this repository. Validate against your target account before use.

The source database is `mdm_starter`; change it consistently with your actual PostgreSQL database. The target mirror database must not already exist. Review administrator grants, supported types, CDC prerequisites, refresh behaviour, current product availability and charges. Do not treat the refresh setting as an SLA.

The views cover accounts, Golden Records, intake, change requests, simulated sync events, products and match candidates. Golden Record aggregation is illustrative, not an approved field-by-field survivorship policy.

These scripts do not provision Cortex Agents, semantic views, application session-persona mappings or regional policies. The corresponding optional app features will remain unavailable until implemented/configured. Do not grant real-data access until production identity and row-level authorization are complete.
