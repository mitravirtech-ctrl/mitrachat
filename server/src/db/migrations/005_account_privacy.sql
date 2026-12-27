-- Migration 005: Instagram/Telegram-style Public vs Private Account
ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS is_private_account BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_user_profiles_private
  ON user_profiles (is_private_account);
