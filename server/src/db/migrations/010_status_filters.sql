-- Migration 010: Photo Status filter presets (and reuse trim_start_seconds / duration_seconds for photo songs)
ALTER TABLE statuses
  ADD COLUMN IF NOT EXISTS filter_name TEXT NOT NULL DEFAULT 'normal';
