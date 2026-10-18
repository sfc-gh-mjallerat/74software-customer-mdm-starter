-- OPTIONAL SANDBOX EXAMPLE. Review prerequisites, permissions, names and costs before execution.
-- Not executed or compiled as part of local starter validation.
-- ============================================================
-- 74Software MDM - Snowflake analytics layer on top of the Postgres mirror
-- Mirror (created by SNOWFLAKE.POSTGRES.CREATE_MIRROR, app-owned): MDM_STARTER_MIRROR.MDM.*
-- Analytics (this script):                                          MDM_STARTER.MDM_ANALYTICS.*
-- Views read the <table>$LIVE companions. Replication is asynchronous; measure freshness in your environment.
-- ============================================================

CREATE DATABASE IF NOT EXISTS MDM_STARTER COMMENT = '74Software (Axway + SBS) MDM demo - analytics on mirrored Postgres data';
CREATE SCHEMA IF NOT EXISTS MDM_STARTER.MDM_ANALYTICS;

-- One row per source account record (Salesforce Axway / Salesforce SBS)
CREATE OR REPLACE VIEW MDM_STARTER.MDM_ANALYTICS.V_ACCOUNT AS
SELECT
    c.id                                            AS account_id,
    c.golden_id,
    c.source_system,
    c.source_id,
    c.lifecycle_stage,
    c.legal_name,
    c.trade_name,
    c.duns_number,
    c.tax_id                                        AS vat_number,
    c.siren                                         AS registration_number,
    c.city,
    c.country_code,
    rc.name                                         AS country_name,
    rc.region,
    c.customer_type,
    c.segment,
    c.industry_code,
    PARSE_JSON(c.extended_attrs):company_size::STRING  AS company_size,
    PARSE_JSON(c.extended_attrs):account_owner::STRING AS account_owner,
    PARSE_JSON(c.extended_attrs):workday_id::STRING    AS workday_id,
    p.legal_name                                    AS parent_account_name,
    c.dq_score,
    c.completeness,
    IFF(c.duns_number IS NOT NULL, 1, 0)            AS has_duns,
    IFF(c.tax_id IS NOT NULL, 1, 0)                 AS has_vat,
    IFF(c.siren IS NOT NULL, 1, 0)                  AS has_registration_number,
    c.created_at,
    c.updated_at                                    AS modified_at,
    c.updated_by                                    AS modified_by
FROM MDM_STARTER_MIRROR.MDM.CUSTOMER$LIVE c
LEFT JOIN MDM_STARTER_MIRROR.MDM.REF_COUNTRY$LIVE rc ON rc.code = c.country_code
LEFT JOIN MDM_STARTER_MIRROR.MDM.CUSTOMER$LIVE p ON p.id = c.parent_id
WHERE c.is_deleted = FALSE;

-- One row per Golden Record
CREATE OR REPLACE VIEW MDM_STARTER.MDM_ANALYTICS.V_GOLDEN_RECORD AS
SELECT
    golden_id,
    MAX_BY(legal_name, dq_score)                    AS golden_name,
    MAX_BY(country_code, dq_score)                  AS country_code,
    MAX_BY(region, dq_score)                        AS region,
    MAX_BY(segment, dq_score)                       AS segment,
    MAX_BY(company_size, dq_score)                  AS company_size,
    MAX_BY(lifecycle_stage, dq_score)               AS lifecycle_stage,
    COUNT(*)                                        AS source_record_count,
    COUNT_IF(source_system = 'SFDC_AXWAY')          AS axway_record_count,
    COUNT_IF(source_system = 'SFDC_SBS')            AS sbs_record_count,
    IFF(COUNT_IF(source_system = 'SFDC_AXWAY') > 0 AND COUNT_IF(source_system = 'SFDC_SBS') > 0, 1, 0) AS is_shared_axway_sbs,
    MAX(has_duns)                                   AS has_duns,
    MAX(has_vat)                                    AS has_vat,
    MAX(dq_score)                                   AS best_dq_score,
    MAX(modified_at)                                AS last_modified_at
FROM MDM_STARTER.MDM_ANALYTICS.V_ACCOUNT
WHERE golden_id IS NOT NULL
GROUP BY golden_id;

-- Accounts received from Salesforce and the cascade outcome
CREATE OR REPLACE VIEW MDM_STARTER.MDM_ANALYTICS.V_INTAKE_REQUEST AS
SELECT
    i.id                                            AS intake_id,
    i.source_system,
    i.source_id,
    PARSE_JSON(i.payload):legal_name::STRING        AS incoming_account_name,
    PARSE_JSON(i.payload):country_code::STRING      AS country_code,
    rc.region,
    i.matched_rule,
    i.match_confidence,
    i.status                                        AS intake_status,
    i.candidate_golden_id,
    i.golden_id                                     AS resulting_golden_id,
    i.decided_by,
    i.created_at                                    AS received_at,
    i.decided_at,
    DATEDIFF('minute', i.created_at, i.decided_at)  AS minutes_to_decision
FROM MDM_STARTER_MIRROR.MDM.INTAKE_REQUEST$LIVE i
LEFT JOIN MDM_STARTER_MIRROR.MDM.REF_COUNTRY$LIVE rc ON rc.code = PARSE_JSON(i.payload):country_code::STRING;

-- Field-level change requests and their Finance / Sales decision
CREATE OR REPLACE VIEW MDM_STARTER.MDM_ANALYTICS.V_CHANGE_REQUEST AS
SELECT
    cr.id                                           AS change_request_id,
    cr.golden_id,
    c.legal_name                                    AS account_name,
    c.country_code,
    rc.region,
    cr.field_label                                  AS field,
    cr.old_value,
    cr.new_value,
    cr.source_system,
    cr.approver_role,
    cr.status                                       AS change_status,
    cr.requested_by,
    cr.requested_at,
    cr.decided_by,
    cr.decided_at,
    cr.decision_comment,
    DATEDIFF('minute', cr.requested_at, cr.decided_at) AS minutes_to_decision
FROM MDM_STARTER_MIRROR.MDM.CHANGE_REQUEST$LIVE cr
JOIN MDM_STARTER_MIRROR.MDM.CUSTOMER$LIVE c ON c.id = cr.customer_id
LEFT JOIN MDM_STARTER_MIRROR.MDM.REF_COUNTRY$LIVE rc ON rc.code = c.country_code;

-- Outbound messages toward Salesforce Axway / Salesforce SBS / Workday (simulated in the demo)
CREATE OR REPLACE VIEW MDM_STARTER.MDM_ANALYTICS.V_SYNC_EVENT AS
SELECT
    s.id                                            AS sync_event_id,
    s.golden_id,
    s.target_system,
    s.event_type,
    s.status                                        AS delivery_status,
    s.created_by,
    s.created_at
FROM MDM_STARTER_MIRROR.MDM.SYNC_EVENT$LIVE s;

-- Product portfolio (Axway + SBS price books)
CREATE OR REPLACE VIEW MDM_STARTER.MDM_ANALYTICS.V_PRODUCT AS
SELECT
    p.id                                            AS product_id,
    p.golden_id,
    p.source_system,
    p.sku,
    p.name                                          AS product_name,
    p.brand,
    p.lifecycle_stage,
    pc.name                                         AS category,
    parent.name                                     AS product_family,
    p.product_type,
    p.unit_of_measure,
    p.list_price,
    p.currency_code,
    PARSE_JSON(p.extended_attrs):license_model::STRING AS license_model,
    PARSE_JSON(p.extended_attrs):deployment::STRING    AS deployment,
    p.dq_score,
    p.completeness
FROM MDM_STARTER_MIRROR.MDM.PRODUCT$LIVE p
LEFT JOIN MDM_STARTER_MIRROR.MDM.PRODUCT_CATEGORY$LIVE pc ON pc.id = p.category_id
LEFT JOIN MDM_STARTER_MIRROR.MDM.PRODUCT_CATEGORY$LIVE parent ON parent.id = pc.parent_id
WHERE p.is_deleted = FALSE;

-- Duplicate candidates detected by the cascade scan
CREATE OR REPLACE VIEW MDM_STARTER.MDM_ANALYTICS.V_MATCH_CANDIDATE AS
SELECT
    m.id                                            AS match_id,
    m.entity_type,
    REPLACE(m.match_method, 'CASCADE_', '')         AS cascade_rule,
    m.match_score,
    m.status                                        AS match_status,
    a.legal_name                                    AS account_a,
    b.legal_name                                    AS account_b,
    a.source_system                                 AS source_a,
    b.source_system                                 AS source_b,
    m.created_at
FROM MDM_STARTER_MIRROR.MDM.MATCH_CANDIDATE$LIVE m
LEFT JOIN MDM_STARTER_MIRROR.MDM.CUSTOMER$LIVE a ON a.id = m.entity_id_a
LEFT JOIN MDM_STARTER_MIRROR.MDM.CUSTOMER$LIVE b ON b.id = m.entity_id_b
WHERE m.entity_type = 'CUSTOMER';
