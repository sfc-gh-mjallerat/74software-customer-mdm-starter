-- ============================================================
-- 74Software MDM - single, explainable customer quality score
--   completeness = % of the 12 key fields filled
--   dq_score     = % of active CUSTOMER quality rules passed, weighted
--                  (ERROR = 3, WARNING / INFO = 1)
-- Computed by a BEFORE trigger on every insert/update, so the seed data,
-- Account Intake, edits, approvals, merges and "Run DQ" all agree.
-- Per-rule outcomes are stored in mdm.dq_result for the record panel.
-- ============================================================

CREATE OR REPLACE FUNCTION mdm.fn_customer_quality_trigger()
RETURNS TRIGGER AS $$
DECLARE
    v_rule    RECORD;
    v_passed  BOOLEAN;
    v_weight  INT;
    v_total   INT := 0;
    v_ok      INT := 0;
    v_filled  INT := 0;
    v_failed  TEXT[] := '{}';
    v_gate    BOOLEAN;
BEGIN
    -- Quality gate: a record can only move to VALIDATED / ACTIVE if every ERROR rule passes.
    -- Data from Salesforce is never refused; it just can't go live while it's wrong.
    v_gate := TG_OP = 'UPDATE' AND NEW.lifecycle_stage IN ('VALIDATED', 'ACTIVE')
              AND OLD.lifecycle_stage IS DISTINCT FROM NEW.lifecycle_stage;
    -- A record that goes live receives its Golden Record ID
    IF v_gate AND NEW.lifecycle_stage = 'ACTIVE' AND NEW.golden_id IS NULL THEN
        NEW.golden_id := mdm.fn_next_golden_id();
    END IF;

    -- Completeness: 12 key fields (same list as mdm.fn_compute_customer_completeness)
    IF NEW.legal_name IS NOT NULL AND NEW.legal_name <> '' THEN v_filled := v_filled + 1; END IF;
    IF NEW.tax_id        IS NOT NULL THEN v_filled := v_filled + 1; END IF;
    IF NEW.address_line1 IS NOT NULL THEN v_filled := v_filled + 1; END IF;
    IF NEW.city          IS NOT NULL THEN v_filled := v_filled + 1; END IF;
    IF NEW.postal_code   IS NOT NULL THEN v_filled := v_filled + 1; END IF;
    IF NEW.country_code  IS NOT NULL THEN v_filled := v_filled + 1; END IF;
    IF NEW.phone         IS NOT NULL THEN v_filled := v_filled + 1; END IF;
    IF NEW.email         IS NOT NULL THEN v_filled := v_filled + 1; END IF;
    IF NEW.customer_type IS NOT NULL THEN v_filled := v_filled + 1; END IF;
    IF NEW.segment       IS NOT NULL THEN v_filled := v_filled + 1; END IF;
    IF NEW.industry_code IS NOT NULL THEN v_filled := v_filled + 1; END IF;
    IF NEW.duns_number   IS NOT NULL THEN v_filled := v_filled + 1; END IF;
    NEW.completeness := ROUND(v_filled::NUMERIC / 12 * 100, 2);

    -- Quality rules, evaluated against the row being written
    DELETE FROM mdm.dq_result WHERE entity_type = 'CUSTOMER' AND entity_id = NEW.id;
    FOR v_rule IN
        SELECT id, rule_name, sql_expression, severity FROM mdm.dq_rule
        WHERE entity_type = 'CUSTOMER' AND is_active = true
    LOOP
        EXECUTE format('SELECT COALESCE((%s), false) FROM (SELECT ($1).*) t', v_rule.sql_expression)
            INTO v_passed USING NEW;
        v_weight := CASE WHEN v_rule.severity = 'ERROR' THEN 3 ELSE 1 END;
        v_total := v_total + v_weight;
        IF v_passed THEN v_ok := v_ok + v_weight;
        ELSIF v_rule.severity = 'ERROR' THEN v_failed := v_failed || v_rule.rule_name; END IF;
        INSERT INTO mdm.dq_result (rule_id, entity_type, entity_id, passed, evaluated_at)
        VALUES (v_rule.id, 'CUSTOMER', NEW.id, v_passed, NOW());
    END LOOP;

    NEW.dq_score := CASE WHEN v_total > 0 THEN ROUND(100.0 * v_ok / v_total, 2) ELSE 100 END;
    NEW.last_dq_check := NOW();
    IF v_gate AND array_length(v_failed, 1) > 0 THEN
        RAISE EXCEPTION 'Cannot move % to %: %', NEW.legal_name, NEW.lifecycle_stage, array_to_string(v_failed, ' · ')
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_customer_quality ON mdm.customer;
CREATE TRIGGER trg_customer_quality
    BEFORE INSERT OR UPDATE ON mdm.customer
    FOR EACH ROW EXECUTE FUNCTION mdm.fn_customer_quality_trigger();

-- Derived quality columns are recomputed on every write: keep them out of the audit diff
CREATE OR REPLACE FUNCTION mdm.fn_audit_trigger()
RETURNS TRIGGER AS $$
DECLARE
    v_entity_type VARCHAR(20);
    v_entity_id   UUID;
    v_action      VARCHAR(10);
    v_changes     JSONB := '{}';
    v_old_json    JSONB;
    v_new_json    JSONB;
    col_name      TEXT;
BEGIN
    v_entity_type := TG_ARGV[0];

    IF TG_OP = 'DELETE' THEN
        v_entity_id := OLD.id;
        v_action := 'DELETE';
        v_old_json := to_jsonb(OLD);
        INSERT INTO mdm.audit_log(entity_type, entity_id, action, full_record, performed_by)
        VALUES (v_entity_type, v_entity_id, v_action, v_old_json, COALESCE(current_setting('app.current_user', true), CURRENT_USER));
        RETURN OLD;
    END IF;

    IF TG_OP = 'INSERT' THEN
        v_entity_id := NEW.id;
        v_action := 'INSERT';
        v_new_json := to_jsonb(NEW);
        INSERT INTO mdm.audit_log(entity_type, entity_id, action, full_record, performed_by)
        VALUES (v_entity_type, v_entity_id, v_action, v_new_json, COALESCE(current_setting('app.current_user', true), CURRENT_USER));
        RETURN NEW;
    END IF;

    v_entity_id := NEW.id;
    v_action := 'UPDATE';
    v_old_json := to_jsonb(OLD);
    v_new_json := to_jsonb(NEW);

    FOR col_name IN
        SELECT key FROM jsonb_each(v_new_json)
        WHERE key NOT IN ('updated_at', 'updated_by', 'dq_score', 'completeness', 'last_dq_check')
    LOOP
        IF (v_old_json ->> col_name) IS DISTINCT FROM (v_new_json ->> col_name) THEN
            v_changes := v_changes || jsonb_build_object(
                col_name, jsonb_build_object('old', v_old_json -> col_name, 'new', v_new_json -> col_name)
            );
        END IF;
    END LOOP;

    IF v_changes != '{}' THEN
        INSERT INTO mdm.audit_log(entity_type, entity_id, action, changed_fields, full_record, performed_by)
        VALUES (v_entity_type, v_entity_id, v_action, v_changes, v_new_json, COALESCE(current_setting('app.current_user', true), CURRENT_USER));
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Recompute existing rows (a no-op update fires the trigger)
UPDATE mdm.customer SET last_dq_check = NOW();
