-- 009: reversible merges and validated (locked) field values. Additive only.
SET search_path TO mdm, public;

-- Snapshots taken just before a merge so it can be undone exactly.
ALTER TABLE mdm.merge_history ADD COLUMN IF NOT EXISTS match_candidate_id INT;
ALTER TABLE mdm.merge_history ADD COLUMN IF NOT EXISTS survivor_before    JSONB;
ALTER TABLE mdm.merge_history ADD COLUMN IF NOT EXISTS loser_before       JSONB;
ALTER TABLE mdm.merge_history ADD COLUMN IF NOT EXISTS unmerged_by        VARCHAR(80);
ALTER TABLE mdm.merge_history ADD COLUMN IF NOT EXISTS unmerged_at        TIMESTAMPTZ;

-- A steward validates a value; merges keep it unless a reviewer explicitly picks the other one.
CREATE TABLE IF NOT EXISTS mdm.field_lock (
    entity_type VARCHAR(20)  NOT NULL,
    entity_id   UUID         NOT NULL,
    field       VARCHAR(80)  NOT NULL,
    value       TEXT,
    locked_by   VARCHAR(80)  NOT NULL,
    locked_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    PRIMARY KEY (entity_type, entity_id, field)
);
