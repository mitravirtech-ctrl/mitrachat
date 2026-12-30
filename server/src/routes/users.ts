import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool';
import { updateProfileSchema } from '../lib/validation';
import { buildObjectKey, createPresignedDownloadUrl, createPresignedUploadUrl, uploadBuffer } from '../lib/storage';
import { isStorageConfigured } from '../config/env';
import { authenticate, requireActive } from '../middleware/auth';
import { asyncHandler, HttpError } from '../middleware/error';

const router = Router();
router.use(authenticate, requireActive);

// GET /api/users/me/privacy (WhatsApp-style Status & Last Seen privacy settings)
router.get(
  '/me/privacy',
  asyncHandler(async (req, res) => {
    const result = await query<{
      show_last_seen: boolean;
      show_online_status: boolean;
      show_read_receipts: boolean;
      is_private_account: boolean;
      last_seen_visibility: string | null;
      last_seen_except_ids: string[] | null;
      status_visibility: string | null;
      status_except_ids: string[] | null;
      status_only_ids: string[] | null;
    }>(
      `SELECT show_last_seen, show_online_status, show_read_receipts,
              COALESCE(is_private_account, FALSE) AS is_private_account,
              COALESCE(last_seen_visibility, CASE WHEN show_last_seen THEN 'everyone' ELSE 'nobody' END) AS last_seen_visibility,
              COALESCE(last_seen_except_ids, '[]'::jsonb) AS last_seen_except_ids,
              COALESCE(status_visibility, 'contacts') AS status_visibility,
              COALESCE(status_except_ids, '[]'::jsonb) AS status_except_ids,
              COALESCE(status_only_ids, '[]'::jsonb) AS status_only_ids
       FROM user_profiles
       WHERE user_id = $1`,
      [req.user!.id]
    );
    const r = result.rows[0];
    res.json({
      showLastSeen: Boolean(r?.show_last_seen ?? true),
      showOnlineStatus: Boolean(r?.show_online_status ?? true),
      showReadReceipts: Boolean(r?.show_read_receipts ?? true),
      isPrivateAccount: Boolean(r?.is_private_account ?? false),
      lastSeenVisibility: r?.last_seen_visibility || 'everyone',
      lastSeenExceptIds: Array.isArray(r?.last_seen_except_ids) ? r.last_seen_except_ids : [],
      statusVisibility: r?.status_visibility || 'contacts',
      statusExceptIds: Array.isArray(r?.status_except_ids) ? r.status_except_ids : [],
      statusOnlyIds: Array.isArray(r?.status_only_ids) ? r.status_only_ids : [],
    });
  })
);

// PATCH /api/users/me/privacy
router.patch(
  '/me/privacy',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      lastSeenVisibility: z.enum(['everyone', 'contacts', 'except', 'nobody']).optional(),
      lastSeenExceptIds: z.array(z.string().uuid()).max(200).optional(),
      statusVisibility: z.enum(['contacts', 'except', 'only']).optional(),
      statusExceptIds: z.array(z.string().uuid()).max(200).optional(),
      statusOnlyIds: z.array(z.string().uuid()).max(200).optional(),
      showOnlineStatus: z.boolean().optional(),
      showReadReceipts: z.boolean().optional(),
      isPrivateAccount: z.boolean().optional(),
    });
    const data = schema.parse(req.body);
    const fields: string[] = [];
    const values: unknown[] = [];

    if (data.lastSeenVisibility !== undefined) {
      values.push(data.lastSeenVisibility);
      fields.push(`last_seen_visibility = $${values.length}`);
      values.push(data.lastSeenVisibility !== 'nobody');
      fields.push(`show_last_seen = $${values.length}`);
    }
    if (data.lastSeenExceptIds !== undefined) {
      values.push(JSON.stringify(data.lastSeenExceptIds));
      fields.push(`last_seen_except_ids = $${values.length}::jsonb`);
    }
    if (data.statusVisibility !== undefined) {
      values.push(data.statusVisibility);
      fields.push(`status_visibility = $${values.length}`);
    }
    if (data.statusExceptIds !== undefined) {
      values.push(JSON.stringify(data.statusExceptIds));
      fields.push(`status_except_ids = $${values.length}::jsonb`);
    }
    if (data.statusOnlyIds !== undefined) {
      values.push(JSON.stringify(data.statusOnlyIds));
      fields.push(`status_only_ids = $${values.length}::jsonb`);
    }
    if (data.showOnlineStatus !== undefined) {
      values.push(data.showOnlineStatus);
      fields.push(`show_online_status = $${values.length}`);
    }
    if (data.showReadReceipts !== undefined) {
      values.push(data.showReadReceipts);
      fields.push(`show_read_receipts = $${values.length}`);
    }
    if (data.isPrivateAccount !== undefined) {
      values.push(data.isPrivateAccount);
      fields.push(`is_private_account = $${values.length}`);
    }

    if (fields.length === 0) {
      throw new HttpError(400, 'No privacy settings provided.', 'EMPTY_UPDATE');
    }

    values.push(req.user!.id);
    const result = await query<{
      show_last_seen: boolean;
      show_online_status: boolean;
      show_read_receipts: boolean;
      is_private_account: boolean;
      last_seen_visibility: string;
      last_seen_except_ids: string[];
      status_visibility: string;
      status_except_ids: string[];
      status_only_ids: string[];
    }>(
      `UPDATE user_profiles
       SET ${fields.join(', ')}, updated_at = NOW()
       WHERE user_id = $${values.length}
       RETURNING show_last_seen, show_online_status, show_read_receipts,
                 COALESCE(is_private_account, FALSE) AS is_private_account,
                 last_seen_visibility, last_seen_except_ids,
                 status_visibility, status_except_ids, status_only_ids`,
      values
    );
    const r = result.rows[0];
    res.json({
      showLastSeen: Boolean(r.show_last_seen),
      showOnlineStatus: Boolean(r.show_online_status),
      showReadReceipts: Boolean(r.show_read_receipts),
      isPrivateAccount: Boolean(r.is_private_account),
      lastSeenVisibility: r.last_seen_visibility,
      lastSeenExceptIds: Array.isArray(r.last_seen_except_ids) ? r.last_seen_except_ids : [],
      statusVisibility: r.status_visibility,
      statusExceptIds: Array.isArray(r.status_except_ids) ? r.status_except_ids : [],
      statusOnlyIds: Array.isArray(r.status_only_ids) ? r.status_only_ids : [],
    });
  })
);

// PATCH /api/users/me/profile
router.patch(
  '/me/profile',
  asyncHandler(async (req, res) => {
    const data = updateProfileSchema.parse(req.body);
    const fields: string[] = [];
    const values: unknown[] = [];

    const map: Array<[keyof typeof data, string]> = [
      ['displayName', 'display_name'],
      ['bio', 'bio'],
      ['uniqueHandle', 'unique_handle'],
      ['avatarObjectKey', 'avatar_object_key'],
      ['showLastSeen', 'show_last_seen'],
      ['showOnlineStatus', 'show_online_status'],
      ['showReadReceipts', 'show_read_receipts'],
      ['isPrivateAccount', 'is_private_account'],
      ['allowProfilePhotoVisibility', 'allow_profile_photo_visibility'],
    ];

    for (const [jsKey, col] of map) {
      if (data[jsKey] !== undefined) {
        values.push(data[jsKey]);
        fields.push(`${col} = $${values.length}`);
      }
    }

    if (fields.length === 0) {
      throw new HttpError(400, 'No profile fields provided to update.', 'EMPTY_UPDATE');
    }

    values.push(req.user!.id);
    const result = await query(
      `UPDATE user_profiles
       SET ${fields.join(', ')}, updated_at = NOW()
       WHERE user_id = $${values.length}
       RETURNING user_id, unique_handle, display_name, bio, avatar_object_key,
                 show_last_seen, show_online_status, show_read_receipts,
                 COALESCE(is_private_account, FALSE) AS is_private_account,
                 allow_profile_photo_visibility`,
      values
    );

    const r = result.rows[0];
    let avatarUrl: string | null = null;
    if (r.avatar_object_key && isStorageConfigured) {
      avatarUrl = await createPresignedDownloadUrl({ objectKey: r.avatar_object_key }).catch(() => null);
    }

    res.json({
      profile: {
        userId: r.user_id,
        uniqueHandle: r.unique_handle,
        displayName: r.display_name,
        bio: r.bio,
        avatarObjectKey: r.avatar_object_key,
        avatarUrl,
        showLastSeen: r.show_last_seen,
        showOnlineStatus: r.show_online_status,
        showReadReceipts: r.show_read_receipts,
        isPrivateAccount: Boolean(r.is_private_account),
        allowProfilePhotoVisibility: r.allow_profile_photo_visibility,
      },
    });
  })
);

// POST /api/users/me/avatar (direct base64 upload — 100% reliable on Android release APKs)
router.post(
  '/me/avatar',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      base64: z.string().min(16).max(12_000_000),
      contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
      fileName: z.string().trim().min(1).max(120).default('avatar.jpg'),
    });
    const { base64, contentType, fileName } = schema.parse(req.body);
    const cleaned = base64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
    const buffer = Buffer.from(cleaned, 'base64');
    if (buffer.length === 0) {
      throw new HttpError(400, 'Invalid image data.', 'INVALID_IMAGE');
    }

    const objectKey = buildObjectKey('avatars', req.user!.id, fileName);
    await uploadBuffer({ objectKey, contentType, body: buffer });

    await query(
      `UPDATE user_profiles SET avatar_object_key = $1, updated_at = NOW() WHERE user_id = $2`,
      [objectKey, req.user!.id]
    );

    const avatarUrl = await createPresignedDownloadUrl({ objectKey }).catch(() => null);
    res.json({ avatarObjectKey: objectKey, avatarUrl, message: 'Profile photo updated!' });
  })
);

// POST /api/users/me/avatar-upload-url
router.post(
  '/me/avatar-upload-url',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      fileName: z.string().trim().min(1).max(120),
      contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
    });
    const { fileName, contentType } = schema.parse(req.body);
    const objectKey = buildObjectKey('avatars', req.user!.id, fileName);
    const signed = await createPresignedUploadUrl({ objectKey, contentType, expiresInSeconds: 300 });
    res.json(signed);
  })
);

// DELETE /api/users/me (self account deletion)
router.delete(
  '/me',
  asyncHandler(async (req, res) => {
    if (req.user!.role === 'owner') {
      throw new HttpError(400, 'Owner account cannot self-delete. Transfer ownership first.', 'OWNER_PROTECTED');
    }
    await withTransaction(async (client) => {
      await client.query(`UPDATE device_sessions SET revoked_at = NOW() WHERE user_id = $1`, [req.user!.id]);
      await client.query(`UPDATE push_tokens SET active = FALSE WHERE user_id = $1`, [req.user!.id]);
      await client.query(
        `UPDATE users
         SET account_status = 'deleted', deleted_at = NOW(),
             email = CONCAT('deleted_', id::text, '@deleted.mitrachat.local'),
             updated_at = NOW()
         WHERE id = $1`,
        [req.user!.id]
      );
      await client.query(
        `UPDATE user_profiles SET display_name = 'Deleted User', bio = '', avatar_object_key = NULL WHERE user_id = $1`,
        [req.user!.id]
      );
    });
    res.json({ message: 'Your account has been deleted.' });
  })
);

// GET /api/users/discover (Telegram/Instagram-style list of Public accounts + your contacts)
router.get(
  '/discover',
  asyncHandler(async (req, res) => {
    const result = await query<{
      id: string;
      unique_handle: string;
      display_name: string;
      bio: string;
      avatar_object_key: string | null;
      is_online: boolean;
      last_seen_at: Date;
      show_online_status: boolean;
      show_last_seen: boolean;
      is_private_account: boolean;
      is_contact: boolean;
    }>(
      `SELECT u.id, p.unique_handle, p.display_name, p.bio, p.avatar_object_key,
              COALESCE(pr.is_online, FALSE) AS is_online,
              COALESCE(pr.last_seen_at, u.created_at) AS last_seen_at,
              p.show_online_status, p.show_last_seen,
              COALESCE(p.is_private_account, FALSE) AS is_private_account,
              EXISTS(SELECT 1 FROM contacts c WHERE c.owner_id = $1 AND c.contact_user_id = u.id) AS is_contact
       FROM users u
       JOIN user_profiles p ON p.user_id = u.id
       LEFT JOIN user_presence pr ON pr.user_id = u.id
       WHERE u.account_status = 'active'
         AND u.email_verified = TRUE
         AND u.id <> $1
         AND (
           COALESCE(p.is_private_account, FALSE) = FALSE
           OR EXISTS (SELECT 1 FROM contacts c WHERE c.owner_id = $1 AND c.contact_user_id = u.id)
           OR EXISTS (
             SELECT 1 FROM conversation_members cm1
             JOIN conversation_members cm2 ON cm2.conversation_id = cm1.conversation_id
             WHERE cm1.user_id = $1 AND cm2.user_id = u.id AND cm1.left_at IS NULL AND cm2.left_at IS NULL
           )
         )
         AND NOT EXISTS (
           SELECT 1 FROM blocked_users b
           WHERE (b.blocker_id = $1 AND b.blocked_id = u.id)
              OR (b.blocker_id = u.id AND b.blocked_id = $1)
         )
         AND (
           COALESCE(p.is_private_account, FALSE) = FALSE
           OR EXISTS (SELECT 1 FROM contacts c WHERE c.owner_id = $1 AND c.contact_user_id = u.id)
           OR EXISTS (
             SELECT 1 FROM conversation_members cm1
             JOIN conversation_members cm2 ON cm2.conversation_id = cm1.conversation_id
             WHERE cm1.user_id = $1 AND cm2.user_id = u.id AND cm1.left_at IS NULL AND cm2.left_at IS NULL
           )
         )
       ORDER BY p.display_name ASC
       LIMIT 100`,
      [req.user!.id]
    );

    const users = await Promise.all(
      result.rows.map(async (r) => ({
        id: r.id,
        uniqueHandle: r.unique_handle,
        displayName: r.display_name,
        bio: r.bio,
        avatarUrl:
          r.avatar_object_key && isStorageConfigured
            ? await createPresignedDownloadUrl({ objectKey: r.avatar_object_key }).catch(() => null)
            : null,
        isOnline: r.show_online_status ? r.is_online : false,
        lastSeenAt: r.show_last_seen ? r.last_seen_at : null,
        isPrivateAccount: Boolean(r.is_private_account),
        isContact: r.is_contact,
      }))
    );

    res.json({ users });
  })
);

// GET /api/users/search?q= (respects Public vs Private account setting)
router.get(
  '/search',
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 2) {
      res.json({ users: [] });
      return;
    }

    const pattern = `%${q}%`;
    const result = await query<{
      id: string;
      unique_handle: string;
      display_name: string;
      bio: string;
      avatar_object_key: string | null;
      is_online: boolean;
      last_seen_at: Date;
      show_online_status: boolean;
      show_last_seen: boolean;
      is_contact: boolean;
    }>(
      `SELECT u.id, p.unique_handle, p.display_name, p.bio, p.avatar_object_key,
              COALESCE(pr.is_online, FALSE) AS is_online,
              COALESCE(pr.last_seen_at, u.created_at) AS last_seen_at,
              p.show_online_status, p.show_last_seen,
              EXISTS(SELECT 1 FROM contacts c WHERE c.owner_id = $1 AND c.contact_user_id = u.id) AS is_contact
       FROM users u
       JOIN user_profiles p ON p.user_id = u.id
       LEFT JOIN user_presence pr ON pr.user_id = u.id
       WHERE u.account_status = 'active'
         AND u.email_verified = TRUE
         AND u.id <> $1
         AND (
           COALESCE(p.is_private_account, FALSE) = FALSE
           OR EXISTS (SELECT 1 FROM contacts c WHERE c.owner_id = $1 AND c.contact_user_id = u.id)
           OR EXISTS (
             SELECT 1 FROM conversation_members cm1
             JOIN conversation_members cm2 ON cm2.conversation_id = cm1.conversation_id
             WHERE cm1.user_id = $1 AND cm2.user_id = u.id AND cm1.left_at IS NULL AND cm2.left_at IS NULL
           )
         )
         AND NOT EXISTS (
           SELECT 1 FROM blocked_users b
           WHERE (b.blocker_id = $1 AND b.blocked_id = u.id)
              OR (b.blocker_id = u.id AND b.blocked_id = $1)
         )
         AND (
           p.display_name ILIKE $2
           OR p.unique_handle ILIKE $2
           OR LOWER(u.email) = LOWER($3)
         )
       ORDER BY p.display_name ASC
       LIMIT 20`,
      [req.user!.id, pattern, q]
    );

    const users = await Promise.all(
      result.rows.map(async (r) => ({
        id: r.id,
        uniqueHandle: r.unique_handle,
        displayName: r.display_name,
        bio: r.bio,
        avatarUrl:
          r.avatar_object_key && isStorageConfigured
            ? await createPresignedDownloadUrl({ objectKey: r.avatar_object_key }).catch(() => null)
            : null,
        isOnline: r.show_online_status ? r.is_online : false,
        lastSeenAt: r.show_last_seen ? r.last_seen_at : null,
        isContact: r.is_contact,
      }))
    );

    res.json({ users });
  })
);

// GET /api/users/contacts
router.get(
  '/contacts',
  asyncHandler(async (req, res) => {
    const result = await query<{
      id: string;
      unique_handle: string;
      display_name: string;
      nickname: string | null;
      bio: string;
      avatar_object_key: string | null;
      is_online: boolean;
      last_seen_at: Date;
      show_online_status: boolean;
      show_last_seen: boolean;
    }>(
      `SELECT u.id, p.unique_handle, p.display_name, c.nickname, p.bio, p.avatar_object_key,
              COALESCE(pr.is_online, FALSE) AS is_online,
              COALESCE(pr.last_seen_at, u.created_at) AS last_seen_at,
              p.show_online_status, p.show_last_seen
       FROM contacts c
       JOIN users u ON u.id = c.contact_user_id
       JOIN user_profiles p ON p.user_id = u.id
       LEFT JOIN user_presence pr ON pr.user_id = u.id
       WHERE c.owner_id = $1 AND u.account_status = 'active'
       ORDER BY COALESCE(c.nickname, p.display_name) ASC`,
      [req.user!.id]
    );

    const contacts = await Promise.all(
      result.rows.map(async (r) => ({
        id: r.id,
        uniqueHandle: r.unique_handle,
        displayName: r.display_name,
        nickname: r.nickname,
        bio: r.bio,
        avatarUrl:
          r.avatar_object_key && isStorageConfigured
            ? await createPresignedDownloadUrl({ objectKey: r.avatar_object_key }).catch(() => null)
            : null,
        isOnline: r.show_online_status ? r.is_online : false,
        lastSeenAt: r.show_last_seen ? r.last_seen_at : null,
      }))
    );

    res.json({ contacts });
  })
);

// POST /api/users/contacts
router.post(
  '/contacts',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      contactUserId: z.string().uuid(),
      nickname: z.string().trim().max(64).optional(),
    });
    const { contactUserId, nickname } = schema.parse(req.body);
    if (contactUserId === req.user!.id) {
      throw new HttpError(400, 'Cannot add yourself as a contact.', 'INVALID_ACTION');
    }

    const exists = await query(
      `SELECT 1 FROM users WHERE id = $1 AND account_status = 'active' AND email_verified = TRUE`,
      [contactUserId]
    );
    if (exists.rows.length === 0) {
      throw new HttpError(404, 'Approved user not found.', 'NOT_FOUND');
    }

    await query(
      `INSERT INTO contacts (owner_id, contact_user_id, nickname)
       VALUES ($1, $2, $3)
       ON CONFLICT (owner_id, contact_user_id)
       DO UPDATE SET nickname = COALESCE(EXCLUDED.nickname, contacts.nickname)`,
      [req.user!.id, contactUserId, nickname ?? null]
    );

    res.status(201).json({ message: 'Contact saved.' });
  })
);

// DELETE /api/users/contacts/:contactUserId
router.delete(
  '/contacts/:contactUserId',
  asyncHandler(async (req, res) => {
    await query('DELETE FROM contacts WHERE owner_id = $1 AND contact_user_id = $2', [
      req.user!.id,
      req.params.contactUserId,
    ]);
    res.json({ message: 'Contact removed.' });
  })
);

// GET /api/users/blocked
router.get(
  '/blocked',
  asyncHandler(async (req, res) => {
    const result = await query(
      `SELECT u.id, p.unique_handle, p.display_name, b.reason, b.created_at
       FROM blocked_users b
       JOIN users u ON u.id = b.blocked_id
       JOIN user_profiles p ON p.user_id = u.id
       WHERE b.blocker_id = $1
       ORDER BY b.created_at DESC`,
      [req.user!.id]
    );
    res.json({ blocked: result.rows });
  })
);

// POST /api/users/blocked
router.post(
  '/blocked',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      blockedUserId: z.string().uuid(),
      reason: z.string().trim().max(200).optional(),
    });
    const { blockedUserId, reason } = schema.parse(req.body);
    if (blockedUserId === req.user!.id) {
      throw new HttpError(400, 'Cannot block yourself.', 'INVALID_ACTION');
    }
    await query(
      `INSERT INTO blocked_users (blocker_id, blocked_id, reason)
       VALUES ($1, $2, $3)
       ON CONFLICT (blocker_id, blocked_id) DO NOTHING`,
      [req.user!.id, blockedUserId, reason ?? null]
    );
    res.status(201).json({ message: 'User blocked.' });
  })
);

// DELETE /api/users/blocked/:blockedUserId
router.delete(
  '/blocked/:blockedUserId',
  asyncHandler(async (req, res) => {
    await query('DELETE FROM blocked_users WHERE blocker_id = $1 AND blocked_id = $2', [
      req.user!.id,
      req.params.blockedUserId,
    ]);
    res.json({ message: 'User unblocked.' });
  })
);

// POST /api/users/reports
router.post(
  '/reports',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      reportedUserId: z.string().uuid(),
      reason: z.string().trim().min(3).max(120),
      details: z.string().trim().max(1000).optional(),
    });
    const data = schema.parse(req.body);
    await query(
      `INSERT INTO user_reports (reporter_id, reported_user_id, reason, details)
       VALUES ($1, $2, $3, $4)`,
      [req.user!.id, data.reportedUserId, data.reason, data.details ?? null]
    );
    res.status(201).json({ message: 'Report submitted for admin review.' });
  })
);

export default router;
