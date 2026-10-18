-- ============================================================
-- 74Software MDM - Governance extensions
--   * Golden Record ID sequence (independent from source IDs)
--   * Intake requests: account arriving from Salesforce, cascade result, Finance decision
--   * Field-level change requests routed to Finance or Sales
--   * Sync events toward Salesforce Axway / Salesforce SBS / Workday (simulated outbound)
-- Column mapping kept from the generic template:
--   tax_id = VAT number, siren = company registration number,
--   extended_attrs.company_size = Company Size
-- ============================================================

SET search_path TO mdm, public;

CREATE SEQUENCE IF NOT EXISTS mdm.golden_id_seq START WITH 1000;

CREATE OR REPLACE FUNCTION mdm.fn_next_golden_id()
RETURNS VARCHAR AS $$
    SELECT 'GR-' || LPAD(nextval('mdm.golden_id_seq')::TEXT, 6, '0');
$$ LANGUAGE sql;

CREATE TABLE IF NOT EXISTS mdm.intake_request (
    id                    SERIAL PRIMARY KEY,
    source_system         VARCHAR(40) NOT NULL,           -- SFDC_AXWAY | SFDC_SBS
    source_id             VARCHAR(80) NOT NULL,
    payload               JSONB NOT NULL,                 -- account as received from Salesforce
    matched_rule          VARCHAR(20) NOT NULL,           -- DUNS | VAT | REG_NO | NAME | NONE
    match_confidence      NUMERIC(5,2) NOT NULL,          -- 100 / 80 / 80 / 20 / 0 (business rule)
    match_detail          JSONB NOT NULL DEFAULT '{}',    -- rules evaluated in cascade order
    candidate_customer_id UUID,
    candidate_golden_id   VARCHAR(40),
    status                VARCHAR(30) NOT NULL,           -- AUTO_LINKED | PENDING_FINANCE | LINKED | CREATED
    resulting_customer_id UUID,
    golden_id             VARCHAR(40),
    decided_by            VARCHAR(80),
    decided_at            TIMESTAMPTZ,
    created_by            VARCHAR(80) NOT NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_intake_status ON mdm.intake_request(status);

CREATE TABLE IF NOT EXISTS mdm.change_request (
    id               SERIAL PRIMARY KEY,
    customer_id      UUID NOT NULL REFERENCES mdm.customer(id),
    golden_id        VARCHAR(40),
    field_name       VARCHAR(80) NOT NULL,                -- legal_name, extended_attrs.company_size, ...
    field_label      VARCHAR(120) NOT NULL,
    old_value        TEXT,
    new_value        TEXT,
    source_system    VARCHAR(40) NOT NULL,                -- system that initiated the change
    approver_role    VARCHAR(20) NOT NULL,                -- FINANCE | SALES
    status           VARCHAR(20) NOT NULL DEFAULT 'PENDING', -- PENDING | APPROVED | REJECTED
    requested_by     VARCHAR(80) NOT NULL,
    requested_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    decided_by       VARCHAR(80),
    decided_at       TIMESTAMPTZ,
    decision_comment TEXT
);
CREATE INDEX IF NOT EXISTS idx_change_request_status ON mdm.change_request(status, approver_role);

CREATE TABLE IF NOT EXISTS mdm.sync_event (
    id            SERIAL PRIMARY KEY,
    golden_id     VARCHAR(40),
    customer_id   UUID,
    target_system VARCHAR(40) NOT NULL,                   -- SFDC_AXWAY | SFDC_SBS | WORKDAY
    event_type    VARCHAR(40) NOT NULL,                   -- GOLDEN_ID_RETURNED | GOLDEN_RECORD_CREATED | CHANGE_PUBLISHED | CHANGE_REJECTED
    payload       JSONB NOT NULL DEFAULT '{}',
    status        VARCHAR(20) NOT NULL DEFAULT 'SIMULATED', -- outbound connectors are not wired in the demo
    created_by    VARCHAR(80) NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sync_event_time ON mdm.sync_event(created_at);

-- Software offers have no EAN / packshot: product completeness is computed on 8 fields
CREATE OR REPLACE FUNCTION mdm.fn_compute_product_completeness(p_id UUID)
RETURNS NUMERIC AS $$
DECLARE
    v_total INT := 8;
    v_filled INT := 0;
    v_rec mdm.product;
BEGIN
    SELECT * INTO v_rec FROM mdm.product WHERE id = p_id;
    IF v_rec.name IS NOT NULL AND v_rec.name != '' THEN v_filled := v_filled + 1; END IF;
    IF v_rec.sku IS NOT NULL THEN v_filled := v_filled + 1; END IF;
    IF v_rec.short_desc IS NOT NULL THEN v_filled := v_filled + 1; END IF;
    IF v_rec.long_desc IS NOT NULL THEN v_filled := v_filled + 1; END IF;
    IF v_rec.brand IS NOT NULL THEN v_filled := v_filled + 1; END IF;
    IF v_rec.manufacturer IS NOT NULL THEN v_filled := v_filled + 1; END IF;
    IF v_rec.category_id IS NOT NULL THEN v_filled := v_filled + 1; END IF;
    IF v_rec.list_price IS NOT NULL THEN v_filled := v_filled + 1; END IF;
    RETURN ROUND((v_filled::NUMERIC / v_total) * 100, 2);
END;
$$ LANGUAGE plpgsql;

-- Registration numbers (CIN, HRB, ACN...) exceed the template SIREN width
ALTER TABLE mdm.customer ALTER COLUMN siren TYPE VARCHAR(40);
