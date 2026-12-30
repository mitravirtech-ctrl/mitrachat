-- Migration 009: Video Status (with custom start/duration time) and Photo Status background Song/Audio
ALTER TABLE statuses
  ADD COLUMN IF NOT EXISTS audio_object_key TEXT,
  ADD COLUMN IF NOT EXISTS audio_title TEXT,
  ADD COLUMN IF NOT EXISTS duration_seconds INTEGER,
  ADD COLUMN IF NOT EXISTS trim_start_seconds INTEGER NOT NULL DEFAULT 0;

DO $$
DECLARE
  cname text;
BEGIN
  SELECT conname INTO cname
  FROM pg_constraint
  WHERE conrelid = 'statuses'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%status_type%';
  IF cname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE statuses DROP CONSTRAINT %I', cname);
  END IF;
  ALTER TABLE statuses
    ADD CONSTRAINT statuses_status_type_check
    CHECK (status_type IN ('text', 'image', 'video'));
END $$;
