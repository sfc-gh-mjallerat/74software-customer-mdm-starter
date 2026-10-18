-- ============================================================
-- 74Software MDM - Reference data (countries, categories, attributes, DQ rules)
-- Customer and product records are loaded by 005_demo_reset.sql
-- ============================================================

SET search_path TO mdm, public;

-- Reference: Countries — region = 74Software sales region (EMEA / Americas / APAC)
INSERT INTO mdm.ref_country (code, name, region) VALUES
('FRA', 'France', 'EMEA'),
('GBR', 'United Kingdom', 'EMEA'),
('DEU', 'Germany', 'EMEA'),
('NLD', 'Netherlands', 'EMEA'),
('BEL', 'Belgium', 'EMEA'),
('ITA', 'Italy', 'EMEA'),
('ESP', 'Spain', 'EMEA'),
('CHE', 'Switzerland', 'EMEA'),
('IRL', 'Ireland', 'EMEA'),
('SWE', 'Sweden', 'EMEA'),
('ARE', 'United Arab Emirates', 'EMEA'),
('USA', 'United States', 'Americas'),
('CAN', 'Canada', 'Americas'),
('BRA', 'Brazil', 'Americas'),
('MEX', 'Mexico', 'Americas'),
('JPN', 'Japan', 'APAC'),
('SGP', 'Singapore', 'APAC'),
('AUS', 'Australia', 'APAC'),
('IND', 'India', 'APAC'),
('KOR', 'South Korea', 'APAC')
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, region = EXCLUDED.region;

-- Reference: Languages
INSERT INTO mdm.ref_language (code, name) VALUES
('fr', 'French'), ('en', 'English'), ('de', 'German'),
('nl', 'Dutch'), ('it', 'Italian'), ('es', 'Spanish'),
('pt', 'Portuguese'), ('ja', 'Japanese'), ('ko', 'Korean')
ON CONFLICT (code) DO NOTHING;

-- Reference: Currencies
INSERT INTO mdm.ref_currency (code, name, symbol) VALUES
('EUR', 'Euro', '€'), ('GBP', 'British Pound', '£'),
('USD', 'US Dollar', '$'), ('CHF', 'Swiss Franc', 'CHF'),
('SEK', 'Swedish Krona', 'kr'), ('CAD', 'Canadian Dollar', 'C$'),
('BRL', 'Brazilian Real', 'R$'), ('MXN', 'Mexican Peso', 'Mex$'),
('JPY', 'Japanese Yen', '¥'), ('SGD', 'Singapore Dollar', 'S$'),
('AUD', 'Australian Dollar', 'A$'), ('INR', 'Indian Rupee', '₹'),
('KRW', 'South Korean Won', '₩'), ('AED', 'UAE Dirham', 'AED')
ON CONFLICT (code) DO NOTHING;

-- Reference: Lifecycle stages
INSERT INTO mdm.ref_lifecycle_stage (entity_type, stage_code, stage_label, sort_order, is_terminal) VALUES
('CUSTOMER', 'DRAFT',     'Draft',             10, FALSE),
('CUSTOMER', 'REVIEW',    'Under Review',      20, FALSE),
('CUSTOMER', 'VALIDATED', 'Validated',         30, FALSE),
('CUSTOMER', 'ACTIVE',    'Active',            40, FALSE),
('CUSTOMER', 'SUSPENDED', 'Suspended',         50, FALSE),
('CUSTOMER', 'ARCHIVED',  'Archived',          60, TRUE),
('PRODUCT',  'DRAFT',     'Draft',             10, FALSE),
('PRODUCT',  'ENRICHMENT','Enrichment',        20, FALSE),
('PRODUCT',  'REVIEW',    'Under Review',      30, FALSE),
('PRODUCT',  'APPROVED',  'Approved',          40, FALSE),
('PRODUCT',  'PUBLISHED', 'Generally Available', 50, FALSE),
('PRODUCT',  'DISCONTINUED','End of Life',     60, TRUE)
ON CONFLICT (entity_type, stage_code) DO NOTHING;

-- Reference: Transitions
INSERT INTO mdm.ref_lifecycle_transition (entity_type, from_stage_code, to_stage_code, required_role) VALUES
('CUSTOMER', 'DRAFT',     'REVIEW',    'DATA_STEWARD'),
('CUSTOMER', 'REVIEW',    'VALIDATED', 'DATA_STEWARD'),
('CUSTOMER', 'REVIEW',    'DRAFT',     'DATA_STEWARD'),
('CUSTOMER', 'VALIDATED', 'ACTIVE',    'DATA_MANAGER'),
('CUSTOMER', 'ACTIVE',    'SUSPENDED', 'DATA_MANAGER'),
('CUSTOMER', 'SUSPENDED', 'ACTIVE',    'DATA_MANAGER'),
('CUSTOMER', 'ACTIVE',    'ARCHIVED',  'DATA_MANAGER'),
('PRODUCT',  'DRAFT',     'ENRICHMENT','DATA_STEWARD'),
('PRODUCT',  'ENRICHMENT','REVIEW',    'DATA_STEWARD'),
('PRODUCT',  'REVIEW',    'APPROVED',  'PRODUCT_MANAGER'),
('PRODUCT',  'REVIEW',    'ENRICHMENT','PRODUCT_MANAGER'),
('PRODUCT',  'APPROVED',  'PUBLISHED', 'DATA_MANAGER'),
('PRODUCT',  'PUBLISHED', 'DISCONTINUED','DATA_MANAGER')
ON CONFLICT (entity_type, from_stage_code, to_stage_code) DO NOTHING;

-- Product categories (74Software portfolio)
INSERT INTO mdm.product_category (code, name, level) VALUES
('AMPLIFY', 'Axway Amplify Platform',      0),
('MFT',     'Axway Managed File Transfer', 0),
('B2B',     'Axway B2B Integration',       0),
('FIN',     'Axway Financial Solutions',   0),
('SBS',     'SBS Banking Platform',        0),
('SRV',     'Services & Support',          0)
ON CONFLICT (code) DO NOTHING;

INSERT INTO mdm.product_category (code, name, parent_id, level) VALUES
('AMPLIFY_API',  'API Management',           (SELECT id FROM mdm.product_category WHERE code='AMPLIFY'), 1),
('AMPLIFY_INT',  'Integration (iPaaS)',      (SELECT id FROM mdm.product_category WHERE code='AMPLIFY'), 1),
('MFT_ST',       'SecureTransport',          (SELECT id FROM mdm.product_category WHERE code='MFT'), 1),
('MFT_CFT',      'Transfer CFT',             (SELECT id FROM mdm.product_category WHERE code='MFT'), 1),
('B2B_B2BI',     'B2Bi & EDI',               (SELECT id FROM mdm.product_category WHERE code='B2B'), 1),
('FIN_FAH',      'Financial Accounting Hub', (SELECT id FROM mdm.product_category WHERE code='FIN'), 1),
('SBS_CORE',     'Core Banking',             (SELECT id FROM mdm.product_category WHERE code='SBS'), 1),
('SBS_LEND',     'Lending & Leasing',        (SELECT id FROM mdm.product_category WHERE code='SBS'), 1),
('SBS_DIGI',     'Digital Banking',          (SELECT id FROM mdm.product_category WHERE code='SBS'), 1),
('SRV_SUPPORT',  'Maintenance & Support',    (SELECT id FROM mdm.product_category WHERE code='SRV'), 1),
('SRV_PS',       'Professional Services',    (SELECT id FROM mdm.product_category WHERE code='SRV'), 1)
ON CONFLICT (code) DO NOTHING;

-- Dynamic attribute definitions
INSERT INTO mdm.attribute_definition (entity_type, attribute_key, display_label, data_type, is_mandatory, category, sort_order) VALUES
('CUSTOMER', 'company_size',      'Company Size (employees)', 'LOV',    FALSE, NULL, 10),
('CUSTOMER', 'payment_terms',     'Payment Terms',            'LOV',    TRUE,  NULL, 20),
('CUSTOMER', 'account_owner',     'Account Owner (Sales)',    'TEXT',   FALSE, NULL, 30),
('CUSTOMER', 'sfdc_axway_id',     'Salesforce Axway ID',      'TEXT',   FALSE, NULL, 40),
('CUSTOMER', 'sfdc_sbs_id',       'Salesforce SBS ID',        'TEXT',   FALSE, NULL, 50),
('CUSTOMER', 'workday_id',        'Workday Customer ID',      'TEXT',   FALSE, NULL, 60),
('PRODUCT',  'license_model',     'License Model',            'LOV',    FALSE, NULL, 10),
('PRODUCT',  'deployment',        'Deployment',               'LOV',    FALSE, NULL, 20),
('PRODUCT',  'product_line',      'Product Line',             'TEXT',   FALSE, NULL, 30)
ON CONFLICT (entity_type, attribute_key) DO NOTHING;

UPDATE mdm.attribute_definition SET lov_values = '["1-200","201-500","501-1000","1001-5000","5001-10000","10000+"]' WHERE attribute_key = 'company_size';
UPDATE mdm.attribute_definition SET lov_values = '["Net 30","Net 45","Net 60","Net 90"]' WHERE attribute_key = 'payment_terms';
UPDATE mdm.attribute_definition SET lov_values = '["Subscription","Perpetual","Usage-based","Fixed fee"]' WHERE attribute_key = 'license_model';
UPDATE mdm.attribute_definition SET lov_values = '["SaaS","Managed Cloud","On-premise","Hybrid"]' WHERE attribute_key = 'deployment';

-- ============================================================
-- DATA QUALITY RULES (tax_id = VAT number, siren = company registration number)
-- ============================================================
INSERT INTO mdm.dq_rule (entity_type, rule_code, rule_name, rule_type, sql_expression, severity) VALUES
('CUSTOMER', 'CUS_COMP_NAME',      'Account must have a legal name',            'COMPLETENESS', 'legal_name IS NOT NULL AND legal_name != ''''', 'ERROR'),
('CUSTOMER', 'CUS_COMP_COUNTRY',   'Account must have a country',               'COMPLETENESS', 'country_code IS NOT NULL', 'ERROR'),
('CUSTOMER', 'CUS_COMP_DUNS',      'Account should have a DUNS number',         'COMPLETENESS', 'duns_number IS NOT NULL', 'WARNING'),
('CUSTOMER', 'CUS_VALID_DUNS',     'DUNS must be 9 digits',                     'VALIDITY',     'duns_number IS NULL OR duns_number ~ ''^[0-9]{9}$''', 'ERROR'),
('CUSTOMER', 'CUS_COMP_VAT',       'Active account must have a VAT / Tax ID',   'COMPLETENESS', 'lifecycle_stage != ''ACTIVE'' OR tax_id IS NOT NULL', 'ERROR'),
('CUSTOMER', 'CUS_COMP_REGNO',     'Account should have a registration number', 'COMPLETENESS', 'siren IS NOT NULL', 'WARNING'),
('CUSTOMER', 'CUS_COMP_ADDRESS',   'Account should have a full address',        'COMPLETENESS', 'address_line1 IS NOT NULL AND city IS NOT NULL AND postal_code IS NOT NULL', 'WARNING'),
('CUSTOMER', 'CUS_VALID_EMAIL',    'Email format must be valid',                'VALIDITY',     'email IS NULL OR email ~ ''^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$''', 'ERROR'),
('CUSTOMER', 'CUS_COMP_GOLDEN',    'Active account must have a Golden Record ID','CONSISTENCY', 'lifecycle_stage != ''ACTIVE'' OR golden_id IS NOT NULL', 'ERROR'),
('PRODUCT',  'PRD_COMP_SKU',       'Offer must have a SKU',                     'COMPLETENESS', 'sku IS NOT NULL AND sku != ''''', 'ERROR'),
('PRODUCT',  'PRD_COMP_DESC',      'Offer should have a description',           'COMPLETENESS', 'short_desc IS NOT NULL', 'WARNING'),
('PRODUCT',  'PRD_COMP_PRICE',     'Offer must have a list price',              'COMPLETENESS', 'list_price IS NOT NULL AND list_price > 0', 'ERROR'),
('PRODUCT',  'PRD_COMP_BRAND',     'Offer should have a brand (Axway / SBS)',   'COMPLETENESS', 'brand IS NOT NULL', 'WARNING')
ON CONFLICT (rule_code) DO NOTHING;
