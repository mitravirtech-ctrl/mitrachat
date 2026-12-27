-- Migration 002: Per-user Chat Lock / Hidden Chats (WhatsApp-style)
ALTER TABLE conversation_members
  ADD COLUMN IF NOT EXISTS is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_conv_members_user_locked
  ON conversation_members (user_id, is_locked)
  WHERE left_at IS NULL;
