-- MitraChat migration 008: WhatsApp-style Status & Last Seen privacy controls
ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS last_seen_visibility TEXT NOT NULL DEFAULT 'everyone',
  ADD COLUMN IF NOT EXISTS last_seen_except_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS status_visibility TEXT NOT NULL DEFAULT 'contacts',
  ADD COLUMN IF NOT EXISTS status_except_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS status_only_ids JSONB NOT NULL DEFAULT '[]'::jsonb;
