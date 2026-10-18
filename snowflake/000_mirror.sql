-- OPTIONAL SANDBOX EXAMPLE. Review prerequisites, permissions, names and costs before execution.
-- Not executed or compiled as part of local starter validation.
-- ============================================================
-- 74Software MDM - CDC mirror Snowflake Postgres -> Snowflake
-- The target database is created by the mirror and must not exist beforehand
-- (it cannot be reused after a mirror was dropped: pick a new name in that case).
-- ============================================================

GRANT APPLICATION ROLE snowflake.postgres_mirror_admin TO ROLE ACCOUNTADMIN;
GRANT USAGE ON POSTGRES INSTANCE MDM_STARTER_PG TO APPLICATION snowflake;

CALL SNOWFLAKE.POSTGRES.CREATE_MIRROR(
    mirror_name       => 'mdm_starter_mirror',
    postgres_instance => 'MDM_STARTER_PG',
    postgres_database => 'mdm_starter',
    target_database   => 'MDM_STARTER_MIRROR',
    postgres_tables   => NULL,
    postgres_schemas  => ['mdm'],
    refresh_interval  => '1 minute'
);
