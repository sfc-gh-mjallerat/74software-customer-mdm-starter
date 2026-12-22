import pool from './db.js';

// Additive, idempotent schema changes applied on API start, so the deployed app does not depend on
// someone reaching Postgres from a laptop. Mirrors postgres/009_merge_lineage_locks.sql.
const MIGRATIONS: { name: string; sql: string }[] = [
  {
    name: '009_merge_lineage_locks',
    sql: `
      ALTER TABLE mdm.merge_history ADD COLUMN IF NOT EXISTS match_candidate_id INT;
      ALTER TABLE mdm.merge_history ADD COLUMN IF NOT EXISTS survivor_before    JSONB;
      ALTER TABLE mdm.merge_history ADD COLUMN IF NOT EXISTS loser_before       JSONB;
      ALTER TABLE mdm.merge_history ADD COLUMN IF NOT EXISTS unmerged_by        VARCHAR(80);
      ALTER TABLE mdm.merge_history ADD COLUMN IF NOT EXISTS unmerged_at        TIMESTAMPTZ;
      CREATE TABLE IF NOT EXISTS mdm.field_lock (
        entity_type VARCHAR(20) NOT NULL,
        entity_id   UUID        NOT NULL,
        field       VARCHAR(80) NOT NULL,
        value       TEXT,
        locked_by   VARCHAR(80) NOT NULL,
        locked_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (entity_type, entity_id, field)
      );`,
  },
];

export async function runStartupMigrations(): Promise<void> {
  for (const m of MIGRATIONS) {
    try {
      await pool.query(m.sql);
      console.log(`Migration ${m.name}: applied`);
    } catch (e) {
      // Never block startup: the features that need it degrade gracefully
      console.error(`Migration ${m.name} failed: ${(e as Error).message}`);
    }
  }
}
