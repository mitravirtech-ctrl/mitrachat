-- Migration 004: Admin-controlled app settings (no code changes needed)
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO app_settings (key, value)
VALUES
  ('allow_registration_requests', 'true'::jsonb),
  ('allow_google_signup', 'true'::jsonb)
ON CONFLICT (key) DO NOTHING;
