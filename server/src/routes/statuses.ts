import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool';
import { buildObjectKey, createPresignedDownloadUrl, createPresignedUploadUrl, uploadBuffer } from '../lib/storage';
import { isStorageConfigured } from '../config/env';
import { authenticate, requireActive } from '../middleware/auth';
import { asyncHandler, HttpError } from '../middleware/error';

const router = Router();
router.use(authenticate, requireActive);

// POST /api/statuses/photo (direct base64 upload — supports optional background song)
router.post(
  '/photo',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      base64: z.string().min(16).max(12_000_000),
      contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
      fileName: z.string().trim().min(1).max(160).default('status.jpg'),
      body: z.string().max(500).default(''),
      audioObjectKey: z.string().trim().max(400).optional().nullable(),
      audioTitle: z.string().trim().max(160).optional().nullable(),
      durationSeconds: z.number().int().min(1).max(180).optional().nullable(),
      trimStartSeconds: z.number().int().min(0).max(600).default(0),
      filterName: z.string().trim().max(24).default('normal'),
    });
    const {
      base64,
      contentType,
      fileName,
      body,
      audioObjectKey,
      audioTitle,
      durationSeconds,
      trimStartSeconds,
      filterName,
    } = schema.parse(req.body);
    const cleaned = base64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
    const buffer = Buffer.from(cleaned, 'base64');
    if (buffer.length === 0) {
      throw new HttpError(400, 'Invalid image data.', 'INVALID_IMAGE');
    }

    const objectKey = buildObjectKey('messages', `status-${req.user!.id}`, fileName);
    await uploadBuffer({ objectKey, contentType, body: buffer });

    const result = await query(
      `INSERT INTO statuses (user_id, status_type, body, bg_color, media_object_key, audio_object_key, audio_title, duration_seconds, trim_start_seconds, filter_name, expires_at)
       VALUES ($1, 'image', $2, '#000000', $3, $4, $5, $6, $7, $8, NOW() + INTERVAL '24 hours')
       RETURNING id, status_type, body, bg_color, audio_title, duration_seconds, trim_start_seconds, filter_name, expires_at, created_at`,
      [
        req.user!.id,
        body.trim(),
        objectKey,
        audioObjectKey ?? null,
        audioTitle ?? null,
        durationSeconds ?? null,
        trimStartSeconds ?? 0,
        filterName || 'normal',
      ]
    );

    const mediaUrl = await createPresignedDownloadUrl({ objectKey, expiresInSeconds: 86400 }).catch(() => null);
    res.status(201).json({ status: { ...result.rows[0], mediaUrl } });
  })
);

// POST /api/statuses/upload-url (supports image, video, and audio/song uploads)
router.post(
  '/upload-url',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      fileName: z.string().trim().min(1).max(160),
      contentType: z.enum([
        'image/jpeg',
        'image/png',
        'image/webp',
        'video/mp4',
        'video/quicktime',
        'video/webm',
        'audio/mpeg',
        'audio/mp4',
        'audio/m4a',
        'audio/x-m4a',
        'audio/wav',
        'audio/ogg',
        'audio/aac',
      ]),
    });
    const { fileName, contentType } = schema.parse(req.body);
    const objectKey = buildObjectKey('messages', `status-${req.user!.id}`, fileName);
    const signed = await createPresignedUploadUrl({ objectKey, contentType, expiresInSeconds: 300 });
    res.json(signed);
  })
);

// GET /api/statuses (active 24h statuses from self + contacts + chat peers)
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const userId = req.user!.id;
    const rows = await query<{
      id: string;
      user_id: string;
      status_type: 'text' | 'image' | 'video';
      body: string;
      bg_color: string;
      media_object_key: string | null;
      audio_object_key: string | null;
      audio_title: string | null;
      duration_seconds: number | null;
      trim_start_seconds: number | null;
      filter_name: string | null;
      expires_at: Date;
      created_at: Date;
      display_name: string;
      avatar_object_key: string | null;
      view_count: string;
      viewed_by_me: boolean;
      like_count: string;
      liked_by_me: boolean;
    }>(
      `SELECT s.id, s.user_id, s.status_type, s.body, s.bg_color, s.media_object_key,
              s.audio_object_key, s.audio_title, s.duration_seconds, COALESCE(s.trim_start_seconds, 0) AS trim_start_seconds,
              COALESCE(s.filter_name, 'normal') AS filter_name,
              s.expires_at, s.created_at,
              p.display_name, p.avatar_object_key,
              (SELECT COUNT(*) FROM status_views sv WHERE sv.status_id = s.id) AS view_count,
              EXISTS(SELECT 1 FROM status_views sv WHERE sv.status_id = s.id AND sv.viewer_id = $1) AS viewed_by_me,
              (SELECT COUNT(*) FROM status_likes sl WHERE sl.status_id = s.id) AS like_count,
              EXISTS(SELECT 1 FROM status_likes sl WHERE sl.status_id = s.id AND sl.user_id = $1) AS liked_by_me
       FROM statuses s
       JOIN user_profiles p ON p.user_id = s.user_id
       WHERE s.expires_at > NOW()
         AND (
           s.user_id = $1
           OR (
             (
               EXISTS (SELECT 1 FROM contacts c WHERE c.owner_id = $1 AND c.contact_user_id = s.user_id)
               OR EXISTS (
                 SELECT 1 FROM conversation_members cm1
                 JOIN conversation_members cm2 ON cm2.conversation_id = cm1.conversation_id
                 WHERE cm1.user_id = $1 AND cm2.user_id = s.user_id AND cm1.left_at IS NULL AND cm2.left_at IS NULL
               )
             )
             AND (
               COALESCE(p.status_visibility, 'contacts') = 'contacts'
               OR (
                 COALESCE(p.status_visibility, 'contacts') = 'except'
                 AND NOT (COALESCE(p.status_except_ids, '[]'::jsonb) ? $1::text)
               )
               OR (
                 COALESCE(p.status_visibility, 'contacts') = 'only'
                 AND (COALESCE(p.status_only_ids, '[]'::jsonb) ? $1::text)
               )
             )
           )
         )
         AND NOT EXISTS (
           SELECT 1 FROM blocked_users b
           WHERE (b.blocker_id = $1 AND b.blocked_id = s.user_id)
              OR (b.blocker_id = s.user_id AND b.blocked_id = $1)
         )
       ORDER BY s.created_at DESC
       LIMIT 100`,
      [userId]
    );

    const items = await Promise.all(
      rows.rows.map(async (r) => ({
        id: r.id,
        userId: r.user_id,
        displayName: r.display_name,
        avatarUrl:
          r.avatar_object_key && isStorageConfigured
            ? await createPresignedDownloadUrl({ objectKey: r.avatar_object_key }).catch(() => null)
            : null,
        statusType: r.status_type,
        body: r.body,
        bgColor: r.bg_color,
        mediaUrl:
          r.media_object_key && isStorageConfigured
            ? await createPresignedDownloadUrl({ objectKey: r.media_object_key, expiresInSeconds: 86400 }).catch(() => null)
            : null,
        audioUrl:
          r.audio_object_key && isStorageConfigured
            ? await createPresignedDownloadUrl({ objectKey: r.audio_object_key, expiresInSeconds: 86400 }).catch(() => null)
            : null,
        audioTitle: r.audio_title ?? null,
        durationSeconds: r.duration_seconds ?? null,
        trimStartSeconds: Number(r.trim_start_seconds ?? 0),
        filterName: r.filter_name || 'normal',
        expiresAt: r.expires_at,
        createdAt: r.created_at,
        viewCount: Number(r.view_count),
        viewedByMe: Boolean(r.viewed_by_me),
        likeCount: Number(r.like_count),
        likedByMe: Boolean(r.liked_by_me),
      }))
    );

    res.json({
      myStatuses: items.filter((i) => i.userId === userId),
      recentStatuses: items.filter((i) => i.userId !== userId),
    });
  })
);

// POST /api/statuses
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      statusType: z.enum(['text', 'image', 'video']),
      body: z.string().max(500).default(''),
      bgColor: z.string().trim().max(20).default('#008069'),
      mediaObjectKey: z.string().trim().max(400).optional().nullable(),
      audioObjectKey: z.string().trim().max(400).optional().nullable(),
      audioTitle: z.string().trim().max(160).optional().nullable(),
      durationSeconds: z.number().int().min(1).max(180).optional().nullable(),
      trimStartSeconds: z.number().int().min(0).max(600).default(0),
    });
    const data = schema.parse(req.body);

    if (data.statusType === 'text' && !data.body.trim()) {
      throw new HttpError(400, 'Status text cannot be empty.', 'EMPTY_STATUS');
    }
    if ((data.statusType === 'image' || data.statusType === 'video') && !data.mediaObjectKey) {
      throw new HttpError(400, 'Media object key is required.', 'MEDIA_REQUIRED');
    }

    const result = await query(
      `INSERT INTO statuses (user_id, status_type, body, bg_color, media_object_key, audio_object_key, audio_title, duration_seconds, trim_start_seconds, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW() + INTERVAL '24 hours')
       RETURNING id, status_type, body, bg_color, audio_title, duration_seconds, trim_start_seconds, expires_at, created_at`,
      [
        req.user!.id,
        data.statusType,
        data.body.trim(),
        data.bgColor,
        data.mediaObjectKey ?? null,
        data.audioObjectKey ?? null,
        data.audioTitle ?? null,
        data.durationSeconds ?? null,
        data.trimStartSeconds ?? 0,
      ]
    );
    res.status(201).json({ status: result.rows[0] });
  })
);

// GET /api/statuses/:id/viewers (WhatsApp-style list of who viewed your status)
router.get(
  '/:id/viewers',
  asyncHandler(async (req, res) => {
    const statusRes = await query<{ user_id: string }>(
      `SELECT user_id FROM statuses WHERE id = $1`,
      [req.params.id]
    );
    if (statusRes.rows.length === 0) {
      throw new HttpError(404, 'Status not found.', 'NOT_FOUND');
    }
    if (statusRes.rows[0].user_id !== req.user!.id) {
      throw new HttpError(403, 'Only the status owner can see viewers.', 'FORBIDDEN');
    }

    const rows = await query<{
      viewer_id: string;
      viewed_at: Date;
      display_name: string;
      avatar_object_key: string | null;
    }>(
      `SELECT sv.viewer_id, sv.viewed_at, p.display_name, p.avatar_object_key
       FROM status_views sv
       JOIN user_profiles p ON p.user_id = sv.viewer_id
       WHERE sv.status_id = $1
       ORDER BY sv.viewed_at DESC`,
      [req.params.id]
    );

    const viewers = await Promise.all(
      rows.rows.map(async (r) => ({
        userId: r.viewer_id,
        displayName: r.display_name,
        avatarUrl:
          r.avatar_object_key && isStorageConfigured
            ? await createPresignedDownloadUrl({ objectKey: r.avatar_object_key }).catch(() => null)
            : null,
        viewedAt: r.viewed_at,
      }))
    );

    res.json({ viewers });
  })
);

// POST /api/statuses/:id/like (toggle heart/like on a status)
router.post(
  '/:id/like',
  asyncHandler(async (req, res) => {
    const statusId = req.params.id;
    const userId = req.user!.id;

    const exists = await query(
      `SELECT 1 FROM status_likes WHERE status_id = $1 AND user_id = $2`,
      [statusId, userId]
    );
    let liked = true;
    if (exists.rows.length > 0) {
      await query(
        `DELETE FROM status_likes WHERE status_id = $1 AND user_id = $2`,
        [statusId, userId]
      );
      liked = false;
    } else {
      await query(
        `INSERT INTO status_likes (status_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [statusId, userId]
      );
    }

    const cnt = await query<{ c: string }>(
      `SELECT COUNT(*) AS c FROM status_likes WHERE status_id = $1`,
      [statusId]
    );
    res.json({ liked, likeCount: Number(cnt.rows[0]?.c ?? 0) });
  })
);

// POST /api/statuses/:id/view
router.post(
  '/:id/view',
  asyncHandler(async (req, res) => {
    await query(
      `INSERT INTO status_views (status_id, viewer_id)
       VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [req.params.id, req.user!.id]
    );
    res.json({ ok: true });
  })
);

// DELETE /api/statuses/:id
router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const del = await query(
      `DELETE FROM statuses WHERE id = $1 AND user_id = $2 RETURNING id`,
      [req.params.id, req.user!.id]
    );
    if (del.rows.length === 0) {
      throw new HttpError(404, 'Status not found.', 'NOT_FOUND');
    }
    res.json({ deleted: true });
  })
);

export default router;
