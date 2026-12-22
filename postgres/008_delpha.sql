-- Delpha MCP integration: every live check is cached here so that a demo reset or a
-- re-run never re-submits (and never re-pays) the same Delpha job.
-- No foreign key on purpose: 005_demo_reset truncates customer-linked tables, the cache survives.

CREATE TABLE IF NOT EXISTS mdm.delpha_check (
    id            SERIAL PRIMARY KEY,
    golden_id     VARCHAR(40),
    customer_id   UUID,
    check_type    VARCHAR(30) NOT NULL,                 -- WEBSITE | LEGAL_ID | ULTIMATE_PARENT | LINKEDIN_COMPANY
    tool_name     VARCHAR(80) NOT NULL,                 -- MCP submission tool
    input         JSONB NOT NULL,
    input_hash    VARCHAR(64) NOT NULL,
    job_id        VARCHAR(120),
    status        VARCHAR(20) NOT NULL DEFAULT 'RUNNING', -- RUNNING | DONE | ERROR
    result        JSONB,
    error         TEXT,
    created_by    VARCHAR(80) NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at  TIMESTAMPTZ
);
-- One live (non-failed) job per check type and input
CREATE UNIQUE INDEX IF NOT EXISTS uq_delpha_check_input
    ON mdm.delpha_check(check_type, input_hash) WHERE status <> 'ERROR';
CREATE INDEX IF NOT EXISTS idx_delpha_check_golden ON mdm.delpha_check(golden_id);

-- Evidence attached to a change request raised from a Delpha finding
ALTER TABLE mdm.change_request ADD COLUMN IF NOT EXISTS evidence JSONB;
