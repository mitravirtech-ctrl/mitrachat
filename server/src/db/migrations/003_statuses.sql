-- Migration 003: WhatsApp-style 24-hour Status / Stories
CREATE TABLE IF NOT EXISTS statuses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status_type TEXT NOT NULL DEFAULT 'text' CHECK (status_type IN ('text', 'image')),
  body TEXT NOT NULL DEFAULT '',
  bg_color TEXT NOT NULL DEFAULT '#008069',
  media_object_key TEXT,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_statuses_active ON statuses (expires_at DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_statuses_user ON statuses (user_id, expires_at DESC);

CREATE TABLE IF NOT EXISTS status_views (
  status_id UUID NOT NULL REFERENCES statuses(id) ON DELETE CASCADE,
  viewer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (status_id, viewer_id)
);
