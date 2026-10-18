# Business requirements

## Scope

Reconcile customer identities across `SFDC_AXWAY`, `SFDC_SBS` and Workday. Keep source identifiers and a separate shared Golden Record ID. Customer master data is the required domain; product management and AI are optional foundation modules.

## Requested behaviour

### R1 - Independent identity

Generate a Golden Record identifier independent of Salesforce, Workday and DUNS. Link each source-system/source-ID pair to the shared identity. A sequence or unique random number is acceptable for the first version; the final coding convention is open.

### R2 - Ordered matching, not weighted scoring

Evaluate the first applicable match in this order:

| Order | Criterion | Business label | Outcome |
|---|---|---|---|
| 1 | DUNS | 100% | Link to existing Golden ID; return it to originating Salesforce |
| 2 | VAT number | 80% | Finance decides LINK or CREATE |
| 3 | Registration number | 80% | Finance decides LINK or CREATE |
| 4 | Account name | 20% | Finance decides LINK or CREATE |
| 5 | None | No match | Create new identity; prepare events for Salesforce and Workday |

Move to the next rule when the previous identifier is absent or does not match. Scores are neither additive weights nor calibrated probabilities. DUNS is a matching key, not the generated Golden ID.

### R3 - Finance exception handling

Show the incoming account, proposed existing account, rule and supporting evidence. Finance may link to the proposed identity or create a separate one. Retain the decision actor and timestamp.

### R4 - Existing population

Apply the matching process to existing accounts as well as incoming accounts. Show duplicate candidates, let reviewers compare source values, preserve cross-references and record merge history.

### R5 - Field-owned updates

A Salesforce update becomes a pending request with old and proposed values. Finance owns Account Name; Sales owns Company Size. Approve: apply the value and prepare publication to Workday. Reject: keep the approved value and send a rejection response to the originating Salesforce system. The exact rejection/rollback payload remains to be agreed.

### R6 - Traceability

Expose Modified by and Modified date, request and decision history, matching evidence and integration status. Source-record IDs must remain traceable after consolidation.

### R7 - Regional responsibilities

Segment account visibility and processing responsibilities by region. Define whether each restriction is a UI filter or a security entitlement. Specify how shared global customers and cross-region matches are handled.

### R8 - Quality and operational visibility

Show DUNS/VAT completeness, quality issues, pending approvals, workflow progress and integration events. Provide business screens rather than requiring SQL for daily stewardship.

### R9 - Middleware access

Expose Golden Records and source cross-references through an API. REST is implemented; GraphQL was an option, not a mandatory requirement.

### R10 - Operations and cost

Document availability, backups, inter-zone recovery and failover. Quarter-end continuity is critical. Agree SLA/RPO/RTO rather than assuming them. Estimate recurring application, Postgres, storage, replication, analytics and optional AI consumption separately from development cost.

## Prototype choices, not final customer policy

- A `GR-` sequence supplies IDs; six displayed digits are illustrative, not an enterprise lifetime identifier design.
- Identifier formatting is normalised; account names use trigram similarity with a 0.6 threshold.
- The extended field-ownership map is a proposal beyond Account Name and Company Size.
- New identities start DRAFT and receive an ONBOARDING workflow.
- Completeness measures 12 fields. Quality rule weights are ERROR=3 and WARNING/INFO=1.
- The change-request decision route uses four-eyes approval and stale-value checks.
- Personas illustrate administrator, Finance EMEA, Sales Americas and APAC viewer responsibilities.
- Neutral branding, English screens and invented fixtures support a reproducible demo.

## Decisions still required

1. Is a Golden Record a legal entity, commercial account, billing entity or another unit?
2. Which source wins for each attribute? How do parent/subsidiary relationships affect identity?
3. What happens when multiple candidates share a strong identifier or identifiers conflict?
4. What name threshold and registration-number rules apply per country?
5. What is the complete field-owner and regional entitlement matrix?
6. When is an ID reserved versus an approved record published to downstream systems?
7. How are retries, duplicate events, concurrent approvals and offline systems reconciled?
8. What volumes, latency objectives, recovery objectives and cost assumptions apply?
