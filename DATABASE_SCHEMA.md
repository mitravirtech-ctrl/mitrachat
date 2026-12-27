# MitraChat — Database Schema (Neon PostgreSQL 18)

Project: `MitraChat` (`royal-haze-42979339`), Region: `aws-ap-southeast-1`
Migration File: [`server/src/db/migrations/001_initial_schema.sql`](file:///c:/Users/dell/MitraChat/server/src/db/migrations/001_initial_schema.sql)

## Core Tables (16 Required)
1. **`users`** — Primary user account table (email, scrypt password hash, role `owner|admin|user`, status `pending|active|rejected|deactivated|deleted`, email verification state, inviter reference).
2. **`user_profiles`** — Display name, unique handle, bio, avatar object key (stored in Neon Object Storage), privacy preferences (`show_last_seen`, `show_online_status`, `show_read_receipts`, `allow_profile_photo_visibility`).
3. **`invitations`** — Invite-only registration codes (`MC-XXXX-XXXX`), optional email lock, max/used counts, expiry, creator, status.
4. **`conversations`** — Direct (`1:1`) and `group` chats, unique `direct_pair_key` preventing duplicate 1:1 threads, `last_message_id`, `last_message_at`.
5. **`conversation_members`** — Membership, role (`owner|admin|member`), read marker (`last_read_message_id`, `last_read_at`), mute, archive, soft leave.
6. **`messages`** — Text, image, video, document, audio, voice, and system messages with sender, optional recipient, idempotent `client_message_id`, reply/forward links, edit/delete timestamps, full-text GIN index.
7. **`message_attachments`** — Metadata for private Neon Object Storage objects (`object_key`, `file_name`, `mime_type`, `file_size_bytes`, `duration_ms`, `width`, `height`). No binary blobs in PostgreSQL.
8. **`message_receipts`** — Per-recipient `sent`, `delivered`, `read` status and timestamps.
9. **`message_reactions`** — Emoji reactions keyed by `(message_id, user_id, emoji)`.
10. **`calls`** — Audio and video call records, unique LiveKit `room_name`, status (`ringing|accepted|active|rejected|missed|ended|failed`), timestamps, duration.
11. **`call_participants`** — Per-user call participation role and join/leave timestamps.
12. **`push_tokens`** — Expo push tokens per device/platform.
13. **`user_presence`** — Online state, active WebSocket connection count, `last_seen_at`.
14. **`blocked_users`** — Directional user blocking.
15. **`group_settings`** — Admin send/edit/add restrictions and disappearing message settings.
16. **`device_sessions`** — Revocable server-side sessions (hashed token, device name, platform, expiry).

## Supporting Tables
- **`contacts`** — User-managed approved contacts list with optional nicknames.
- **`email_tokens`** — SHA-256 hashed 6-digit email verification & password reset codes with expiry and consumption tracking.
- **`user_reports`** — User safety reports queued for admin review.
- **`schema_migrations`** — Tracks applied migration files.

## Privacy & Encryption Model
- Transport uses HTTPS / WSS in production (TLS).
- Passwords hashed with Node.js `crypto.scrypt` (random 16-byte salt, constant-time comparison).
- Media files stored privately in Neon Object Storage; short-lived presigned URLs issued only to authorized conversation members.
- Messages are stored server-side in your own Neon PostgreSQL database. True end-to-end encryption (e.g., Signal Protocol / MLS) is **not** claimed in v1.
