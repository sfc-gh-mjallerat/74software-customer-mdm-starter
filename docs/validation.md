# Validation report

## Executed locally

- 18 automated tests passed: deterministic cascade, normalisation, field ownership and actual HTTP change-decision handlers with a mocked PostgreSQL boundary.
- API and UI strict TypeScript checks passed after correcting inherited unused imports and dynamic-field typing issues.
- Vite frontend build passed. Warning remains: the main bundle exceeds 500 kB (approximately 2.67 MB uncompressed); consider route-level code splitting.
- Heuristic public-content scan passed without findings. This is not a guarantee that a comprehensive secret/security review is complete.
- Compatible dependency security updates applied in the starter copy only.
- API `npm audit`: zero reported vulnerabilities after compatible updates.
- Following approval, upgraded UI tooling to Vite 8.3.4 / React plugin 6.1.2 and React Router DOM 7.18.4; UI `npm audit` reports zero vulnerabilities. Tests, typechecking and frontend build passed after these upgrades.
- Configuration-only API smoke test passed: health OK, neutral brand, four personas and HTTP 403 for an unknown persona. No database queries were used in that smoke test.

## Not executed or certified

- PostgreSQL migration/seed execution and real database integration tests. No local Docker executable was available, and no existing demo database was used.
- Browser walkthrough with a populated database, regional authorization penetration testing or concurrency/load tests.
- Snowflake SQL compilation, mirroring, AI calls, cloud provisioning or App Runtime deployment. Destination objects are not provisioned by this handoff.
- Real Salesforce/Workday delivery: integrations are simulated.
- Upstream licence/revision verification: the source repository is not accessible from the publishing account. This handoff uses the local customer-demo snapshot and an independent Git history; upstream rights and exact revision remain unverified.

The HTTP test rollback case verifies that the handler requests ROLLBACK, not that a real database rollback has been tested. All fake personas and business fixtures are illustrative. See the provenance notice for reuse terms. Production use additionally requires the controls in [production readiness](production-readiness.md).
