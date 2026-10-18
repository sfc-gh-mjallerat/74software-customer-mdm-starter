# Production readiness - mandatory review

This is an isolated synthetic-data demo, not a secure production application. `DEMO_MODE=true` is an explicit acknowledgement of that limitation, not a security mechanism. App Runtime login does not by itself bind the selected application persona to the logged-in person.

## Release blockers for real data

- Replace `x-mdm-user` and the persona switcher with server-verified identity. Restrict sessions, actions and records using real entitlements.
- Enforce regional scope on every read and write, including sync logs, middleware reads, match/merge, bulk operations and nested Golden Record sources. Existing filters are inconsistent.
- Use a least-privilege Postgres runtime role. Some inherited routes use `pool.query` without setting user context, while `withUser` sets session state on pooled connections without resetting it. Superuser/BYPASSRLS roles invalidate RLS guarantees. Review pooling and transaction-local context together.
- Centralise field ownership. Direct `extended_attrs` and bulk edits can bypass change approval, including Company Size.
- Validate workflow action values and role permissions on the server. Reference transition roles alone do not enforce approval rights.
- Unify survivorship across list/detail/API/analytics and define canonical Golden Record storage.
- Handle multiple strong-match candidates and cross-region/global identities deliberately. Current selection is not a conflict-resolution engine.
- Apply quality gates to all relevant insert/update paths. The current trigger blocks selected UPDATE transitions, not every ACTIVE insert or edit.
- Revisit generated IDs at scale: the six-digit LPAD format is illustrative and must not truncate larger sequences.
- Replace simulated events with a durable outbox worker, acknowledgements, retries, replay-safe idempotency and dead-letter handling. Distinguish ID reservation from publishable ACTIVE customer data.
- Add concurrency and rollback tests for every mutation route, including stale requests, merge races and workflow races. Sequential duplicate checks alone are insufficient.
- Disable reset permanently outside disposable sandboxes. `ALLOW_DEMO_RESET` defaults off; enabling it permits database-wide demo deletion by a selectable admin persona.
- Remove detailed database errors from client responses before production; review export escaping, input validation, query construction and external link handling.
- Enable optional AI only after reviewing model availability, data handling, prompt injection, regional policy enforcement and cost. AI is not needed for the business cascade.

## Operational decisions

Agree tested capacity, backup/restore, HA, failover, monitoring, retention, upgrade and incident procedures. Confirm SLA, RPO and RTO against the actual service configuration; no such targets are certified by this repository. Pay particular attention to quarter-end continuity.

Measure recurring application hosting, Postgres compute/storage, mirroring, analytical warehouse and optional AI usage separately from build effort. Do not reuse demo consumption as a customer production estimate.

## Dependency policy

Keep lockfiles, run `npm audit` in both packages, review advisories and retest upgrades. A clean dependency audit is not a code security review. Major-version upgrades need UI and runtime regression testing; do not use `npm audit fix --force` blindly.
