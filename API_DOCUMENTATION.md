# MitraChat — API Documentation

Base URL (local): `http://localhost:4000`
WebSocket URL: `ws://localhost:4000/ws?token=<accessToken>`

All protected routes require `Authorization: Bearer <accessToken>`.

## Health
- `GET /health` — Server, Neon DB, Neon Object Storage, LiveKit, and SMTP status.

## Authentication (`/api/auth`)
- `POST /register` — Invite-only registration (`inviteCode`) or approval request (`requestAccess: true`).
- `POST /verify-email` — Verify 6-digit code.
- `POST /resend-verification` — Resend verification code.
- `POST /login` — Email/password login -> `{ accessToken, sessionId, user }`.
- `POST /logout` — Revoke current session.
- `POST /forgot-password` — Request 6-digit password reset code.
- `POST /reset-password` — Reset password and revoke all existing sessions.
- `GET /me` — Current authenticated user profile.
- `GET /sessions` / `DELETE /sessions/:sessionId` — Device session management.

## Invitations (`/api/invitations`)
- `GET /validate/:code` — Validate invitation code (no user leak).
- `GET /` — List created invitations (all for admin/owner).
- `POST /` — Create invite code (optional email lock, max uses, expiry days, note).
- `DELETE /:id` — Revoke active invitation.

## Admin (`/api/admin`, role `owner` or `admin`)
- `GET /overview` — Dashboard counts.
- `GET /users?status=` — Filter users (`pending|active|rejected|deactivated`).
- `POST /users/:userId/approve` — Approve pending/deactivated user.
- `POST /users/:userId/reject` — Reject registration request.
- `POST /users/:userId/deactivate` — Deactivate account & revoke sessions/push tokens.
- `DELETE /users/:userId` — Permanently remove user (owner protected).
- `GET /reports` — View submitted user reports.

## Users & Contacts (`/api/users`)
- `PATCH /me/profile` — Update display name, bio, handle, avatar key, privacy flags.
- `POST /me/avatar-upload-url` — Presigned PUT URL for private avatar upload.
- `DELETE /me` — Self account deletion (anonymizes & revokes sessions).
- `GET /search?q=` — Search approved users (min 2 chars; excludes blocked users).
- `GET /contacts`, `POST /contacts`, `DELETE /contacts/:id`
- `GET /blocked`, `POST /blocked`, `DELETE /blocked/:id`
- `POST /reports` — Report a user.

## Conversations (`/api/conversations`)
- `GET /?q=` — List user's conversations with unread counts, last message, peer online status.
- `POST /direct` — Get or create 1:1 direct conversation.
- `POST /group` — Create group conversation.
- `GET /:id` — Conversation details & member list.
- `POST /:id/read` — Mark conversation read (updates receipts to `read`).
- `POST /:id/members` / `DELETE /:id/members/:userId` — Add/remove/leave group.

## Messages (`/api/messages`)
- `GET /conversation/:conversationId?limit=40&before=ISO` — Paginated history.
- `POST /conversation/:conversationId` — Send text/media/voice message (persists in Neon, emits WS event, sends push notification).
- `PATCH /:id` — Edit own message.
- `DELETE /:id` — Soft-delete own message.
- `POST /:id/reactions` — Toggle emoji reaction.
- `POST /:id/forward` — Forward message to another authorized conversation.
- `GET /search?q=` — Search messages across user's conversations.

## Media (`/api/media`)
- `POST /upload-url` — Presigned PUT URL to private Neon Object Storage (`mitrachat-media`).
- `GET /download-url/:attachmentId` — Authorized presigned GET URL.

## Calls (`/api/calls`)
- `GET /history` — Call history (audio/video/missed).
- `POST /initiate` — Create call row, emit `call:incoming` WS + push, return LiveKit token.
- `POST /:id/accept` — Mark active, return LiveKit token.
- `POST /:id/reject` / `POST /:id/end` — Record status & duration, notify peer.

## Notifications (`/api/notifications`)
- `POST /token` / `DELETE /token` — Register/unregister Expo push token.
