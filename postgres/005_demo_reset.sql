-- DESTRUCTIVE RESET: isolated synthetic-data sandbox only.
-- Names are fictional; no real company identifiers, contacts or prices are supplied.
SET search_path TO mdm, public;
TRUNCATE mdm.sync_event, mdm.change_request, mdm.intake_request,
  mdm.entity_comment, mdm.dq_result, mdm.workflow_step_log,
  mdm.workflow_instance, mdm.merge_history, mdm.match_candidate,
  mdm.audit_log, mdm.product, mdm.customer RESTART IDENTITY CASCADE;
DO $$ BEGIN IF to_regclass('mdm.field_lock') IS NOT NULL THEN TRUNCATE mdm.field_lock; END IF; END $$;
ALTER SEQUENCE mdm.golden_id_seq RESTART WITH 1000;

INSERT INTO mdm.customer
(id, golden_id, source_system, source_id, lifecycle_stage, legal_name, duns_number, tax_id, siren, country_code, city, extended_attrs, created_by)
VALUES
('a0000001-0001-4000-8000-000000000001','GR-000101','SFDC_AXWAY','DEMO-AX-001','ACTIVE','Example Meridian SA','123456789','FRDEMO001','REG-DEMO-001','FRA','Paris','{"company_size":"501-1000"}','system'),
('a0000001-0001-4000-8000-000000000002',NULL,'SFDC_SBS','DEMO-SBS-001','REVIEW','Example Meridian','123456789',NULL,NULL,'FRA','Paris','{}','system'),
('a0000001-0001-4000-8000-000000000003','GR-000105','SFDC_AXWAY','DEMO-AX-002','ACTIVE','Example Cedar SA',NULL,'FRDEMO002','REG-DEMO-002','FRA','Paris','{}','system'),
('a0000001-0001-4000-8000-000000000004','GR-000106','SFDC_AXWAY','DEMO-AX-003','ACTIVE','Example Alder SA','234567890','FRDEMO003','REG-DEMO-003','FRA','Paris','{}','system'),
('a0000001-0001-4000-8000-000000000005','GR-000107','SFDC_SBS','DEMO-SBS-002','ACTIVE','Example Juniper SA',NULL,'FRDEMO004',NULL,'FRA','Paris','{}','system'),
('a0000001-0001-4000-8000-000000000006','GR-000112','SFDC_SBS','DEMO-SBS-003','ACTIVE','Example Cypress SpA',NULL,'ITDEMO005','REG-DEMO-005','ITA','Milano','{}','system'),
('a0000001-0001-4000-8000-000000000007','GR-000118','SFDC_AXWAY','DEMO-AX-004','ACTIVE','Example Redwood Inc','345678901','USDEMO006',NULL,'USA','Boston','{"company_size":"501-1000"}','system');

INSERT INTO mdm.change_request
(customer_id,golden_id,field_name,field_label,old_value,new_value,source_system,approver_role,requested_by)
VALUES
('a0000001-0001-4000-8000-000000000001','GR-000101','legal_name','Account Name','Example Meridian SA','Example Meridian Group','SFDC_AXWAY','FINANCE','claire.dubois@example.com'),
('a0000001-0001-4000-8000-000000000007','GR-000118','extended_attrs.company_size','Company Size','501-1000','1001-5000','SFDC_AXWAY','SALES','claire.dubois@example.com');
