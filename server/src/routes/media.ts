import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool';
import { buildObjectKey, createPresignedDownloadUrl, createPresignedUploadUrl } from '../lib/storage';
import { isStorageConfigured } from '../config/env';
import { authenticate, requireActive, isConversationMember } from '../middleware/auth';
import { asyncHandler, HttpError } from '../middleware/error';

const router = Router();
router.use(authenticate, requireActive);

const ALLOWED_MIME_PREFIXES = ['image/', 'video/', 'audio/'];
const ALLOWED_EXACT_MIMES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
  'application/zip',
]);

function isAllowedMime(mime: string): boolean {
  return ALLOWED_MIME_PREFIXES.some((p) => mime.startsWith(p)) || ALLOWED_EXACT_MIMES.has(mime);
}

// POST /api/media/upload-url
router.post(
  '/upload-url',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      conversationId: z.string().uuid(),
      fileName: z.string().trim().min(1).max(200),
      contentType: z.string().trim().min(1).max(150),
      fileSizeBytes: z.number().int().positive().max(100 * 1024 * 1024),
    });
    const data = schema.parse(req.body);

    if (!(await isConversationMember(data.conversationId, req.user!.id))) {
      throw new HttpError(403, 'Not authorized to upload to this conversation.', 'FORBIDDEN');
    }
    if (!isAllowedMime(data.contentType)) {
      throw new HttpError(400, 'Unsupported file type.', 'UNSUPPORTED_MIME');
    }

    const objectKey = buildObjectKey('messages', data.conversationId, data.fileName);
    const signed = await createPresignedUploadUrl({
      objectKey,
      contentType: data.contentType,
      expiresInSeconds: 300,
    });

    res.json({
      ...signed,
      storageProvider: 'neon-object-storage',
    });
  })
);

// GET /api/media/download-url/:attachmentId
router.get(
  '/download-url/:attachmentId',
  asyncHandler(async (req, res) => {
    if (!isStorageConfigured) {
      throw new HttpError(503, 'Object storage is not configured.', 'STORAGE_NOT_CONFIGURED');
    }

    const attRes = await query<{
      conversation_id: string;
      object_key: string;
      file_name: string;
      mime_type: string;
    }>(
      `SELECT conversation_id, object_key, file_name, mime_type
       FROM message_attachments WHERE id = $1`,
      [req.params.attachmentId]
    );
    if (attRes.rows.length === 0) {
      throw new HttpError(404, 'Attachment not found.', 'NOT_FOUND');
    }

    const att = attRes.rows[0];
    if (!(await isConversationMember(att.conversation_id, req.user!.id))) {
      throw new HttpError(403, 'Not authorized to access this file.', 'FORBIDDEN');
    }

    const url = await createPresignedDownloadUrl({
      objectKey: att.object_key,
      fileName: att.file_name,
      expiresInSeconds: 900,
    });

    res.json({ url, fileName: att.file_name, mimeType: att.mime_type, expiresInSeconds: 900 });
  })
);

export default router;
