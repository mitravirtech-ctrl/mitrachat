import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool';
import { sendMessageSchema } from '../lib/validation';
import { buildObjectKey, createPresignedDownloadUrl, deleteObject, uploadBuffer } from '../lib/storage';
import { sendPushToUsers } from '../lib/push';
import { isStorageConfigured } from '../config/env';
import { authenticate, requireActive, isConversationMember } from '../middleware/auth';
import { asyncHandler, HttpError } from '../middleware/error';
import { emitToUsers, isUserOnline } from '../ws/server';

const router = Router();
router.use(authenticate, requireActive);

async function enrichMessages(rows: Record<string, unknown>[], viewerId: string) {
  if (rows.length === 0) return [];
  const messageIds = rows.map((r) => String(r.id));

  const [attachmentsRes, reactionsRes, receiptsRes, starredRes] = await Promise.all([
    query<{
      id: string;
      message_id: string;
      object_key: string;
      file_name: string;
      mime_type: string;
      file_size_bytes: string;
      duration_ms: number | null;
      width: number | null;
      height: number | null;
    }>(
      `SELECT id, message_id, object_key, file_name, mime_type, file_size_bytes, duration_ms, width, height
       FROM message_attachments WHERE message_id = ANY($1::uuid[])`,
      [messageIds]
    ),
    query<{ message_id: string; user_id: string; emoji: string }>(
      `SELECT message_id, user_id, emoji FROM message_reactions WHERE message_id = ANY($1::uuid[])`,
      [messageIds]
    ),
    query<{ message_id: string; user_id: string; status: string }>(
      `SELECT message_id, user_id, status FROM message_receipts WHERE message_id = ANY($1::uuid[])`,
      [messageIds]
    ),
    query<{ message_id: string }>(
      `SELECT message_id FROM starred_messages WHERE user_id = $1 AND message_id = ANY($2::uuid[])`,
      [viewerId, messageIds]
    ),
  ]);
  const starredSet = new Set(starredRes.rows.map((s) => s.message_id));

  const attMap = new Map<string, Record<string, unknown>[]>();
  for (const a of attachmentsRes.rows) {
    const url = isStorageConfigured
      ? await createPresignedDownloadUrl({ objectKey: a.object_key, fileName: a.file_name }).catch(() => null)
      : null;
    const list = attMap.get(a.message_id) ?? [];
    list.push({
      id: a.id,
      objectKey: a.object_key,
      fileName: a.file_name,
      mimeType: a.mime_type,
      fileSizeBytes: Number(a.file_size_bytes),
      durationMs: a.duration_ms,
      width: a.width,
      height: a.height,
      url,
    });
    attMap.set(a.message_id, list);
  }

  const reactMap = new Map<string, Array<{ emoji: string; count: number; reactedByMe: boolean }>>();
  const groupedTemp = new Map<string, Map<string, { count: number; me: boolean }>>();
  for (const rx of reactionsRes.rows) {
    if (!groupedTemp.has(rx.message_id)) groupedTemp.set(rx.message_id, new Map());
    const inner = groupedTemp.get(rx.message_id)!;
    const entry = inner.get(rx.emoji) ?? { count: 0, me: false };
    entry.count += 1;
    if (rx.user_id === viewerId) entry.me = true;
    inner.set(rx.emoji, entry);
  }
  for (const [mId, inner] of groupedTemp.entries()) {
    reactMap.set(
      mId,
      Array.from(inner.entries()).map(([emoji, info]) => ({ emoji, count: info.count, reactedByMe: info.me }))
    );
  }

  const statusMap = new Map<string, 'sent' | 'delivered' | 'read'>();
  for (const rc of receiptsRes.rows) {
    const current = statusMap.get(rc.message_id) ?? 'sent';
    if (rc.status === 'read') statusMap.set(rc.message_id, 'read');
    else if (rc.status === 'delivered' && current === 'sent') statusMap.set(rc.message_id, 'delivered');
  }

  return rows.map((r) => {
    const id = String(r.id);
    const deleted = Boolean(r.deleted_at);
    return {
      id,
      conversationId: r.conversation_id,
      senderId: r.sender_id,
      senderName: r.sender_name,
      recipientId: r.recipient_id,
      clientMessageId: r.client_message_id,
      messageType: r.message_type,
      body: deleted ? '' : r.body,
      deleted,
      replyToMessageId: r.reply_to_message_id,
      replyPreview: r.reply_preview_body
        ? {
            body: r.reply_preview_deleted ? 'Deleted message' : r.reply_preview_body,
            senderName: r.reply_preview_sender,
          }
        : null,
      forwardedFromMessageId: r.forwarded_from_message_id,
      editedAt: r.edited_at,
      createdAt: r.created_at,
      attachments: deleted ? [] : attMap.get(id) ?? [],
      reactions: reactMap.get(id) ?? [],
      status: r.sender_id === viewerId ? statusMap.get(id) ?? 'sent' : 'read',
      silent: Boolean(r.silent),
      expiresAt: r.expires_at ?? null,
      scheduledFor: r.scheduled_for ?? null,
      starred: starredSet.has(id),
    };
  });
}

// GET /api/messages/conversation/:conversationId?limit=40&before=ISO
router.get(
  '/conversation/:conversationId',
  asyncHandler(async (req, res) => {
    const convId = req.params.conversationId;
    if (!(await isConversationMember(convId, req.user!.id))) {
      throw new HttpError(403, 'Not authorized to access this conversation.', 'FORBIDDEN');
    }

    const limit = Math.min(Math.max(Number(req.query.limit) || 40, 1), 100);
    const before = typeof req.query.before === 'string' ? req.query.before : null;
    const params: unknown[] = [convId, limit + 1, req.user!.id];
    let beforeClause = '';
    if (before) {
      params.push(before);
      beforeClause = `AND m.created_at < $${params.length}::timestamptz`;
    }

    const result = await query(
      `SELECT m.*,
              sp.display_name AS sender_name,
              rm.body AS reply_preview_body,
              rm.deleted_at AS reply_preview_deleted,
              rp.display_name AS reply_preview_sender
       FROM messages m
       JOIN conversation_members viewer_cm
         ON viewer_cm.conversation_id = m.conversation_id AND viewer_cm.user_id = $3
       LEFT JOIN user_profiles sp ON sp.user_id = m.sender_id
       LEFT JOIN messages rm ON rm.id = m.reply_to_message_id
       LEFT JOIN user_profiles rp ON rp.user_id = rm.sender_id
       WHERE m.conversation_id = $1
         AND (viewer_cm.cleared_at IS NULL OR m.created_at > viewer_cm.cleared_at)
         AND (m.expires_at IS NULL OR m.expires_at > NOW())
         AND (m.scheduled_for IS NULL OR m.scheduled_for <= NOW() OR m.sender_id = $3)
         AND NOT EXISTS (
           SELECT 1 FROM deleted_messages dm
           WHERE dm.message_id = m.id AND dm.user_id = $3
         )
         ${beforeClause}
       ORDER BY m.created_at DESC, m.id DESC
       LIMIT $2`,
      params
    );

    const hasMore = result.rows.length > limit;
    const slice = hasMore ? result.rows.slice(0, limit) : result.rows;
    const messages = await enrichMessages(slice.reverse(), req.user!.id);

    res.json({
      messages,
      hasMore,
      nextCursor: hasMore && slice.length > 0 ? slice[0].created_at : null,
    });
  })
);

// POST /api/messages/conversation/:conversationId/photo (direct base64 upload — 100% reliable on Android APKs)
router.post(
  '/conversation/:conversationId/photo',
  asyncHandler(async (req, res) => {
    const convId = req.params.conversationId;
    if (!(await isConversationMember(convId, req.user!.id))) {
      throw new HttpError(403, 'Not authorized to send messages in this conversation.', 'FORBIDDEN');
    }

    const schema = z.object({
      base64: z.string().min(16).max(12_000_000),
      contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
      fileName: z.string().trim().min(1).max(160).default('photo.jpg'),
      clientMessageId: z.string().max(120).optional(),
    });
    const { base64, contentType, fileName, clientMessageId } = schema.parse(req.body);
    const cleaned = base64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
    const buffer = Buffer.from(cleaned, 'base64');
    if (buffer.length === 0) {
      throw new HttpError(400, 'Invalid image data.', 'INVALID_IMAGE');
    }

    const objectKey = buildObjectKey('messages', convId, fileName);
    await uploadBuffer({ objectKey, contentType, body: buffer });

    const membersRes = await query<{ user_id: string }>(
      `SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND left_at IS NULL`,
      [convId]
    );
    const allMemberIds = membersRes.rows.map((r) => r.user_id);
    const otherMemberIds = allMemberIds.filter((id) => id !== req.user!.id);

    const convTypeRes = await query<{ type: string }>('SELECT type FROM conversations WHERE id = $1', [convId]);
    const isDirect = convTypeRes.rows[0]?.type === 'direct';
    const recipientId = isDirect && otherMemberIds.length === 1 ? otherMemberIds[0] : null;

    const insertedId = await withTransaction(async (client) => {
      const msgRes = await client.query<{ id: string }>(
        `INSERT INTO messages (conversation_id, sender_id, recipient_id, client_message_id, message_type, body)
         VALUES ($1, $2, $3, $4, 'image', '')
         RETURNING id`,
        [convId, req.user!.id, recipientId, clientMessageId ?? null]
      );
      const messageId = msgRes.rows[0].id;

      await client.query(
        `INSERT INTO message_attachments
           (message_id, conversation_id, sender_id, object_key, file_name, mime_type, file_size_bytes)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [messageId, convId, req.user!.id, objectKey, fileName, contentType, buffer.length]
      );

      for (const targetId of otherMemberIds) {
        const onlineNow = isUserOnline(targetId);
        await client.query(
          `INSERT INTO message_receipts (message_id, user_id, status, delivered_at)
           VALUES ($1, $2, $3, CASE WHEN $3 = 'delivered' THEN NOW() ELSE NULL END)
           ON CONFLICT DO NOTHING`,
          [messageId, targetId, onlineNow ? 'delivered' : 'sent']
        );
      }

      await client.query(
        `UPDATE conversations
         SET last_message_id = $1, last_message_at = NOW(), updated_at = NOW()
         WHERE id = $2`,
        [messageId, convId]
      );

      await client.query(
        `UPDATE conversation_members SET last_read_at = NOW(), last_read_message_id = $3
         WHERE conversation_id = $1 AND user_id = $2`,
        [convId, req.user!.id, messageId]
      );

      return messageId;
    });

    const msgRow = await query(
      `SELECT m.*, sp.display_name AS sender_name,
              rm.body AS reply_preview_body, rm.deleted_at AS reply_preview_deleted,
              rp.display_name AS reply_preview_sender
       FROM messages m
       LEFT JOIN user_profiles sp ON sp.user_id = m.sender_id
       LEFT JOIN messages rm ON rm.id = m.reply_to_message_id
       LEFT JOIN user_profiles rp ON rp.user_id = rm.sender_id
       WHERE m.id = $1`,
      [insertedId]
    );
    const [message] = await enrichMessages(msgRow.rows, req.user!.id);

    emitToUsers(allMemberIds, {
      type: 'message:new',
      conversationId: convId,
      message,
    });

    sendPushToUsers({
      userIds: otherMemberIds,
      title: 'MitraChat',
      body: 'You have a new message',
      data: { type: 'message', conversationId: convId, messageId: insertedId },
    }).catch(() => {});

    res.status(201).json({ message });
  })
);

// POST /api/messages/conversation/:conversationId
router.post(
  '/conversation/:conversationId',
  asyncHandler(async (req, res) => {
    const convId = req.params.conversationId;
    const data = sendMessageSchema.parse(req.body);

    if (!(await isConversationMember(convId, req.user!.id))) {
      throw new HttpError(403, 'Not authorized to send messages in this conversation.', 'FORBIDDEN');
    }

    if (data.messageType === 'text' && !data.body.trim()) {
      throw new HttpError(400, 'Message body cannot be empty.', 'EMPTY_MESSAGE');
    }

    // Fetch members & check direct blocks
    const membersRes = await query<{ user_id: string }>(
      `SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND left_at IS NULL`,
      [convId]
    );
    const allMemberIds = membersRes.rows.map((r) => r.user_id);
    const otherMemberIds = allMemberIds.filter((id) => id !== req.user!.id);

    const convTypeRes = await query<{ type: string; disappearing_seconds: number | null }>(
      'SELECT type, disappearing_seconds FROM conversations WHERE id = $1',
      [convId]
    );
    const isDirect = convTypeRes.rows[0]?.type === 'direct';
    const disappearingSeconds = convTypeRes.rows[0]?.disappearing_seconds ?? null;
    const isScheduledFuture =
      data.scheduledFor ? new Date(data.scheduledFor).getTime() > Date.now() + 5000 : false;
    const recipientId = isDirect && otherMemberIds.length === 1 ? otherMemberIds[0] : null;

    if (isDirect && recipientId) {
      const blocked = await query(
        `SELECT 1 FROM blocked_users
         WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)`,
        [req.user!.id, recipientId]
      );
      if (blocked.rows.length > 0) {
        throw new HttpError(403, 'Messaging is unavailable because a user is blocked.', 'BLOCKED');
      }
    }

    const insertedId = await withTransaction(async (client) => {
      if (data.clientMessageId) {
        const dup = await client.query<{ id: string }>(
          `SELECT id FROM messages WHERE sender_id = $1 AND client_message_id = $2`,
          [req.user!.id, data.clientMessageId]
        );
        if (dup.rows.length > 0) return dup.rows[0].id;
      }

      const expiresAt =
        disappearingSeconds && disappearingSeconds > 0
          ? new Date(Date.now() + disappearingSeconds * 1000).toISOString()
          : null;
      const msgRes = await client.query<{ id: string }>(
        `INSERT INTO messages (conversation_id, sender_id, recipient_id, client_message_id, message_type, body, reply_to_message_id, silent, expires_at, scheduled_for)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz, $10::timestamptz)
         RETURNING id`,
        [
          convId,
          req.user!.id,
          recipientId,
          data.clientMessageId ?? null,
          data.messageType,
          data.body,
          data.replyToMessageId ?? null,
          Boolean(data.silent),
          expiresAt,
          data.scheduledFor ?? null,
        ]
      );
      const messageId = msgRes.rows[0].id;

      if (data.attachment) {
        await client.query(
          `INSERT INTO message_attachments
             (message_id, conversation_id, sender_id, object_key, file_name, mime_type, file_size_bytes, duration_ms, width, height)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            messageId,
            convId,
            req.user!.id,
            data.attachment.objectKey,
            data.attachment.fileName,
            data.attachment.mimeType,
            data.attachment.fileSizeBytes,
            data.attachment.durationMs ?? null,
            data.attachment.width ?? null,
            data.attachment.height ?? null,
          ]
        );
      }

      for (const targetId of otherMemberIds) {
        const onlineNow = isUserOnline(targetId);
        await client.query(
          `INSERT INTO message_receipts (message_id, user_id, status, delivered_at)
           VALUES ($1, $2, $3, CASE WHEN $3 = 'delivered' THEN NOW() ELSE NULL END)
           ON CONFLICT DO NOTHING`,
          [messageId, targetId, onlineNow ? 'delivered' : 'sent']
        );
      }

      await client.query(
        `UPDATE conversations
         SET last_message_id = $1, last_message_at = NOW(), updated_at = NOW()
         WHERE id = $2`,
        [messageId, convId]
      );

      await client.query(
        `UPDATE conversation_members SET last_read_at = NOW(), last_read_message_id = $3
         WHERE conversation_id = $1 AND user_id = $2`,
        [convId, req.user!.id, messageId]
      );

      return messageId;
    });

    const msgRow = await query(
      `SELECT m.*, sp.display_name AS sender_name,
              rm.body AS reply_preview_body, rm.deleted_at AS reply_preview_deleted,
              rp.display_name AS reply_preview_sender
       FROM messages m
       LEFT JOIN user_profiles sp ON sp.user_id = m.sender_id
       LEFT JOIN messages rm ON rm.id = m.reply_to_message_id
       LEFT JOIN user_profiles rp ON rp.user_id = rm.sender_id
       WHERE m.id = $1`,
      [insertedId]
    );
    const [message] = await enrichMessages(msgRow.rows, req.user!.id);

    // Emit live event via WebSocket (if scheduled for future, emit ONLY to sender)
    emitToUsers(isScheduledFuture ? [req.user!.id] : allMemberIds, {
      type: 'message:new',
      conversationId: convId,
      message,
    });

    // Send discreet push notification (skip if Silent Send or Scheduled for future)
    if (!data.silent && !isScheduledFuture) {
      sendPushToUsers({
        userIds: otherMemberIds,
        title: 'MitraChat',
        body: 'You have a new message',
        data: { type: 'message', conversationId: convId, messageId: insertedId },
      }).catch(() => {});
    }

    res.status(201).json({ message });
  })
);

// PATCH /api/messages/:id (edit own message)
router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const schema = z.object({ body: z.string().trim().min(1).max(10000) });
    const { body } = schema.parse(req.body);

    const updated = await query<{ id: string; conversation_id: string; edited_at: Date }>(
      `UPDATE messages
       SET body = $1, edited_at = NOW()
       WHERE id = $2 AND sender_id = $3 AND deleted_at IS NULL
       RETURNING id, conversation_id, edited_at`,
      [body, req.params.id, req.user!.id]
    );
    if (updated.rows.length === 0) {
      throw new HttpError(404, 'Message not found or not editable.', 'NOT_FOUND');
    }

    const row = updated.rows[0];
    const membersRes = await query<{ user_id: string }>(
      `SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND left_at IS NULL`,
      [row.conversation_id]
    );
    emitToUsers(
      membersRes.rows.map((r) => r.user_id),
      {
        type: 'message:edited',
        conversationId: row.conversation_id,
        messageId: row.id,
        body,
        editedAt: row.edited_at,
      }
    );

    res.json({ id: row.id, body, editedAt: row.edited_at });
  })
);

async function unsendMessages(messageIds: string[], userId: string): Promise<string[]> {
  if (messageIds.length === 0) return [];

  const { deletedRows, objectKeys } = await withTransaction(async (client) => {
    const attRes = await client.query<{ object_key: string }>(
      `SELECT ma.object_key
       FROM message_attachments ma
       JOIN messages m ON m.id = ma.message_id
       WHERE m.id = ANY($1::uuid[]) AND m.sender_id = $2`,
      [messageIds, userId]
    );

    const deletedRes = await client.query<{ id: string; conversation_id: string }>(
      `DELETE FROM messages
       WHERE id = ANY($1::uuid[]) AND sender_id = $2
       RETURNING id, conversation_id`,
      [messageIds, userId]
    );

    const convIds = Array.from(new Set(deletedRes.rows.map((r) => r.conversation_id)));
    for (const convId of convIds) {
      await client.query(
        `UPDATE conversations c
         SET last_message_id = sub.id,
             last_message_at = sub.created_at,
             updated_at = NOW()
         FROM (SELECT 1) AS dummy
         LEFT JOIN LATERAL (
           SELECT id, created_at
           FROM messages
           WHERE conversation_id = $1
           ORDER BY created_at DESC, id DESC
           LIMIT 1
         ) sub ON TRUE
         WHERE c.id = $1`,
        [convId]
      );
    }

    return {
      deletedRows: deletedRes.rows,
      objectKeys: attRes.rows.map((r) => r.object_key),
    };
  });

  if (isStorageConfigured && objectKeys.length > 0) {
    Promise.allSettled(objectKeys.map((key) => deleteObject(key))).catch(() => {});
  }

  const byConv = new Map<string, string[]>();
  for (const row of deletedRows) {
    const list = byConv.get(row.conversation_id) ?? [];
    list.push(row.id);
    byConv.set(row.conversation_id, list);
  }

  for (const [convId, ids] of byConv.entries()) {
    const membersRes = await query<{ user_id: string }>(
      `SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND left_at IS NULL`,
      [convId]
    );
    emitToUsers(
      membersRes.rows.map((r) => r.user_id),
      {
        type: 'message:unsent',
        conversationId: convId,
        messageIds: ids,
      }
    );
  }

  return deletedRows.map((r) => r.id);
}

// POST /api/messages/bulk-delete (multi-select delete: 'me', 'everyone', or 'unsend')
router.post(
  '/bulk-delete',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      messageIds: z.array(z.string().uuid()).min(1).max(100),
      scope: z.enum(['me', 'everyone', 'unsend']).default('me'),
    });
    const { messageIds, scope } = schema.parse(req.body);
    const userId = req.user!.id;

    if (scope === 'me') {
      await query(
        `INSERT INTO deleted_messages (message_id, user_id)
         SELECT m.id, $2
         FROM messages m
         JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = $2
         WHERE m.id = ANY($1::uuid[])
         ON CONFLICT (message_id, user_id) DO NOTHING`,
        [messageIds, userId]
      );
      res.json({ deletedIds: messageIds, scope: 'me' });
      return;
    }

    if (scope === 'unsend') {
      const deletedIds = await unsendMessages(messageIds, userId);
      res.json({ deletedIds, scope: 'unsend' });
      return;
    }

    // scope === 'everyone': only delete messages owned by current user
    const deletedRes = await query<{ id: string; conversation_id: string }>(
      `UPDATE messages
       SET deleted_at = NOW(), body = ''
       WHERE id = ANY($1::uuid[]) AND sender_id = $2
       RETURNING id, conversation_id`,
      [messageIds, userId]
    );

    const byConv = new Map<string, string[]>();
    for (const row of deletedRes.rows) {
      const list = byConv.get(row.conversation_id) ?? [];
      list.push(row.id);
      byConv.set(row.conversation_id, list);
    }

    for (const [convId, ids] of byConv.entries()) {
      const membersRes = await query<{ user_id: string }>(
        `SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND left_at IS NULL`,
        [convId]
      );
      const memberIds = membersRes.rows.map((r) => r.user_id);
      for (const messageId of ids) {
        emitToUsers(memberIds, {
          type: 'message:deleted',
          conversationId: convId,
          messageId,
        });
      }
    }

    res.json({ deletedIds: deletedRes.rows.map((r) => r.id), scope: 'everyone' });
  })
);

// POST /api/messages/:id/unsend (permanently remove own message from both sides with no placeholder)
router.post(
  '/:id/unsend',
  asyncHandler(async (req, res) => {
    const deletedIds = await unsendMessages([req.params.id], req.user!.id);
    if (deletedIds.length === 0) {
      throw new HttpError(404, 'Message not found or not owned by you.', 'NOT_FOUND');
    }
    res.json({ id: req.params.id, unsent: true });
  })
);

// POST /api/messages/:id/delete-for-me (hide a message only for current user)
router.post(
  '/:id/delete-for-me',
  asyncHandler(async (req, res) => {
    const msgRes = await query<{ conversation_id: string }>(
      'SELECT conversation_id FROM messages WHERE id = $1',
      [req.params.id]
    );
    if (msgRes.rows.length === 0) {
      throw new HttpError(404, 'Message not found.', 'NOT_FOUND');
    }
    if (!(await isConversationMember(msgRes.rows[0].conversation_id, req.user!.id))) {
      throw new HttpError(403, 'Not authorized.', 'FORBIDDEN');
    }
    await query(
      `INSERT INTO deleted_messages (message_id, user_id)
       VALUES ($1, $2)
       ON CONFLICT (message_id, user_id) DO NOTHING`,
      [req.params.id, req.user!.id]
    );
    res.json({ id: req.params.id, deletedForMe: true });
  })
);

// DELETE /api/messages/:id (soft delete own message for everyone)
router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const deleted = await query<{ id: string; conversation_id: string }>(
      `UPDATE messages
       SET deleted_at = NOW(), body = ''
       WHERE id = $1 AND sender_id = $2
       RETURNING id, conversation_id`,
      [req.params.id, req.user!.id]
    );
    if (deleted.rows.length === 0) {
      throw new HttpError(404, 'Message not found or not owned by you.', 'NOT_FOUND');
    }
    const row = deleted.rows[0];
    const membersRes = await query<{ user_id: string }>(
      `SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND left_at IS NULL`,
      [row.conversation_id]
    );
    emitToUsers(
      membersRes.rows.map((r) => r.user_id),
      {
        type: 'message:deleted',
        conversationId: row.conversation_id,
        messageId: row.id,
      }
    );
    res.json({ id: row.id, deleted: true });
  })
);

// POST /api/messages/:id/reactions (toggle reaction emoji)
router.post(
  '/:id/reactions',
  asyncHandler(async (req, res) => {
    const schema = z.object({ emoji: z.string().trim().min(1).max(16) });
    const { emoji } = schema.parse(req.body);

    const msgRes = await query<{ conversation_id: string }>(
      'SELECT conversation_id FROM messages WHERE id = $1 AND deleted_at IS NULL',
      [req.params.id]
    );
    if (msgRes.rows.length === 0) {
      throw new HttpError(404, 'Message not found.', 'NOT_FOUND');
    }
    const convId = msgRes.rows[0].conversation_id;
    if (!(await isConversationMember(convId, req.user!.id))) {
      throw new HttpError(403, 'Not authorized.', 'FORBIDDEN');
    }

    const exists = await query(
      `SELECT 1 FROM message_reactions WHERE message_id = $1 AND user_id = $2 AND emoji = $3`,
      [req.params.id, req.user!.id, emoji]
    );

    let action: 'added' | 'removed' = 'added';
    if (exists.rows.length > 0) {
      await query(
        `DELETE FROM message_reactions WHERE message_id = $1 AND user_id = $2 AND emoji = $3`,
        [req.params.id, req.user!.id, emoji]
      );
      action = 'removed';
    } else {
      await query(
        `INSERT INTO message_reactions (message_id, user_id, emoji) VALUES ($1, $2, $3)`,
        [req.params.id, req.user!.id, emoji]
      );
    }

    const membersRes = await query<{ user_id: string }>(
      `SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND left_at IS NULL`,
      [convId]
    );
    emitToUsers(
      membersRes.rows.map((r) => r.user_id),
      {
        type: 'message:reaction',
        conversationId: convId,
        messageId: req.params.id,
        userId: req.user!.id,
        emoji,
        action,
      }
    );

    res.json({ messageId: req.params.id, emoji, action });
  })
);

// POST /api/messages/:id/forward
router.post(
  '/:id/forward',
  asyncHandler(async (req, res) => {
    const schema = z.object({ targetConversationId: z.string().uuid() });
    const { targetConversationId } = schema.parse(req.body);

    const origRes = await query<{
      conversation_id: string;
      message_type: string;
      body: string;
    }>(`SELECT conversation_id, message_type, body FROM messages WHERE id = $1 AND deleted_at IS NULL`, [
      req.params.id,
    ]);
    if (origRes.rows.length === 0) {
      throw new HttpError(404, 'Message not found.', 'NOT_FOUND');
    }
    const orig = origRes.rows[0];
    if (
      !(await isConversationMember(orig.conversation_id, req.user!.id)) ||
      !(await isConversationMember(targetConversationId, req.user!.id))
    ) {
      throw new HttpError(403, 'Not authorized.', 'FORBIDDEN');
    }

    const newId = await withTransaction(async (client) => {
      const m = await client.query<{ id: string }>(
        `INSERT INTO messages (conversation_id, sender_id, message_type, body, forwarded_from_message_id)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [targetConversationId, req.user!.id, orig.message_type, orig.body, req.params.id]
      );
      await client.query(
        `UPDATE conversations SET last_message_id = $1, last_message_at = NOW(), updated_at = NOW() WHERE id = $2`,
        [m.rows[0].id, targetConversationId]
      );
      return m.rows[0].id;
    });

    res.status(201).json({ messageId: newId, targetConversationId });
  })
);

// POST /api/messages/:id/star (WhatsApp-style star/bookmark message)
router.post(
  '/:id/star',
  asyncHandler(async (req, res) => {
    const userId = req.user!.id;
    const messageId = req.params.id;
    const msgRes = await query<{ conversation_id: string }>(
      `SELECT conversation_id FROM messages WHERE id = $1`,
      [messageId]
    );
    if (msgRes.rows.length === 0) {
      throw new HttpError(404, 'Message not found.', 'NOT_FOUND');
    }
    if (!(await isConversationMember(msgRes.rows[0].conversation_id, userId))) {
      throw new HttpError(403, 'Not authorized.', 'FORBIDDEN');
    }
    const exists = await query(
      `SELECT 1 FROM starred_messages WHERE user_id = $1 AND message_id = $2`,
      [userId, messageId]
    );
    let starred = true;
    if (exists.rows.length > 0) {
      await query(`DELETE FROM starred_messages WHERE user_id = $1 AND message_id = $2`, [userId, messageId]);
      starred = false;
    } else {
      await query(`INSERT INTO starred_messages (user_id, message_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [
        userId,
        messageId,
      ]);
    }
    res.json({ messageId, starred });
  })
);

// GET /api/messages/starred (list all starred/saved messages for current user)
router.get(
  '/starred',
  asyncHandler(async (req, res) => {
    const result = await query(
      `SELECT m.id, m.conversation_id, m.body, m.message_type, m.created_at,
              sp.display_name AS sender_name,
              c.type AS conversation_type, c.title AS conversation_title
       FROM starred_messages sm
       JOIN messages m ON m.id = sm.message_id
       JOIN conversations c ON c.id = m.conversation_id
       LEFT JOIN user_profiles sp ON sp.user_id = m.sender_id
       WHERE sm.user_id = $1 AND m.deleted_at IS NULL
       ORDER BY sm.created_at DESC
       LIMIT 60`,
      [req.user!.id]
    );
    res.json({ results: result.rows });
  })
);

// GET /api/messages/conversation/:conversationId/search?q= (in-chat search)
router.get(
  '/conversation/:conversationId/search',
  asyncHandler(async (req, res) => {
    const convId = req.params.conversationId;
    if (!(await isConversationMember(convId, req.user!.id))) {
      throw new HttpError(403, 'Not authorized.', 'FORBIDDEN');
    }
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 1) {
      res.json({ results: [] });
      return;
    }
    const result = await query(
      `SELECT m.id, m.body, m.message_type, m.created_at, sp.display_name AS sender_name
       FROM messages m
       LEFT JOIN user_profiles sp ON sp.user_id = m.sender_id
       WHERE m.conversation_id = $1 AND m.deleted_at IS NULL AND m.body ILIKE $2
       ORDER BY m.created_at DESC
       LIMIT 40`,
      [convId, `%${q}%`]
    );
    res.json({ results: result.rows });
  })
);

// GET /api/messages/search?q=
router.get(
  '/search',
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 2) {
      res.json({ results: [] });
      return;
    }

    const result = await query(
      `SELECT m.id, m.conversation_id, m.body, m.message_type, m.created_at,
              sp.display_name AS sender_name,
              c.type AS conversation_type, c.title AS conversation_title
       FROM messages m
       JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = $1 AND cm.left_at IS NULL
       JOIN conversations c ON c.id = m.conversation_id
       LEFT JOIN user_profiles sp ON sp.user_id = m.sender_id
       WHERE m.deleted_at IS NULL AND m.body ILIKE $2
       ORDER BY m.created_at DESC
       LIMIT 30`,
      [req.user!.id, `%${q}%`]
    );
    res.json({ results: result.rows });
  })
);

export default router;
