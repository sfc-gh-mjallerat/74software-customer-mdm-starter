# Acceptance scenarios

Run automated isolated checks with `npm test`. They cover the cascade, field ownership and HTTP change-decision handlers with a mocked PostgreSQL boundary. They do not certify real database transactions, external integrations or regional security.

## Business walkthrough on a disposable database

| Scenario | Expected result |
|---|---|
| Incoming account with known DUNS | AUTO_LINKED; existing Golden ID; simulated Salesforce response |
| Missing DUNS, known VAT | PENDING_FINANCE at 80%; Finance may LINK or CREATE |
| DUNS differs but VAT matches | Fall through to VAT according to the specified cascade; confirm this policy with Finance |
| Registration only | PENDING_FINANCE at 80% |
| Similar name only | PENDING_FINANCE at 20%, irrespective of raw similarity score |
| No candidate | New Golden ID, DRAFT record and ONBOARDING workflow; simulated Salesforce/Workday events |
| Sales decides a Finance intake request | Refused |
| A decided intake request is decided again | Refused |
| Same Salesforce source ID is submitted twice | Duplicate rejected in sequential processing |
| Account Name change | Finance ownership; approved master value unchanged while pending |
| Company Size change through change-request endpoint | Sales ownership |
| User decides their own change request | Refused by four-eyes check |
| Approved change | Value updated and a simulated Workday event recorded |
| Rejected Salesforce change | Approved value preserved and rejection event prepared |
| Approved hub-originated change | Apply after approval; a rejected hub edit needs no source rollback |
| Underlying field changed since submission | Approval refused as stale |
| Draft record violates an ERROR quality rule | Transition to VALIDATED/ACTIVE refused; workflow step rolled back |
| Existing population scan | Same cascade; records already sharing a Golden ID are skipped |
| Merge review | Chosen survivor and selected fields retained with merge history |
| Golden Record API | Shared identity plus source references and modification metadata |

For the stale-value scenario, use two legitimate competing operations on an isolated test fixture. Do not assume direct Account Name edits bypass approvals: that route now creates a pending request.

## Production security and integration tests still required

Test region violations by calling each API directly, not only by observing filtered screens. Test cross-region Golden Record children, sync logs, bulk changes, unknown/inactive users, unauthorised writes and real identity mapping. Several of these controls are known incomplete and should currently be considered failing acceptance criteria.

Test simultaneous requests, duplicate delivery, delayed Workday acknowledgements, integration outages and recovery. The demo logs no real Salesforce/Workday delivery. Test inserts and edits of already-active records separately from lifecycle transitions: their quality gates differ.

Do not run demo reset or mutation scenarios against existing customer or presentation databases.
