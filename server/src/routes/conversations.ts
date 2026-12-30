import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool';
import { makeDirectPairKey } from '../lib/auth';
import { createPresignedDownloadUrl } from '../lib/storage';
import { isStorageConfigured } from '../config/env';
import { authenticate, requireActive, isConversationMember } from '../middleware/auth';
import { asyncHandler, HttpError } from '../middleware/error';
import { emitToUsers } from '../ws/server';

const router = Router();
router.use(authenticate, requireActive);

function canViewerSeeLastSeen(params: {
  viewerId: string;
  targetShowLastSeen: boolean | null;
  targetVisibility: string | null;
  targetExceptIds: string[] | null;
  isInTargetContacts: boolean;
}): boolean {
  if (!params.targetShowLastSeen) return false;
  const vis = params.targetVisibility || 'everyone';
  if (vis === 'nobody') return false;
  if (vis === 'contacts') return params.isInTargetContacts;
  if (vis === 'except') {
    const except = Array.isArray(params.targetExceptIds) ? params.targetExceptIds : [];
    return !except.includes(params.viewerId);
  }
  return true;
}

// GET /api/conversations
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const lockedParam = req.query.locked;
    const userId = req.user!.id;

    const result = await query<{
      id: string;
      type: 'direct' | 'group';
      title: string | null;
      description: string | null;
      avatar_object_key: string | null;
      last_message_at: Date | null;
      last_message_id: string | null;
      last_message_body: string | null;
      last_message_type: string | null;
      last_message_sender_id: string | null;
      last_message_deleted_at: Date | null;
      is_locked: boolean;
      locked_at: Date | null;
      unread_count: string;
      peer_id: string | null;
      peer_display_name: string | null;
      peer_handle: string | null;
      peer_avatar_key: string | null;
      peer_is_online: boolean | null;
      peer_last_seen_at: Date | null;
      peer_show_online: boolean | null;
      peer_show_last_seen: boolean | null;
      peer_last_seen_visibility: string | null;
      peer_last_seen_except_ids: string[] | null;
      viewer_in_peer_contacts: boolean | null;
      member_count: string;
    }>(
      `SELECT c.id, c.type, c.title, c.description, c.avatar_object_key,
              c.last_message_at, c.last_message_id,
              lm.body AS last_message_body,
              lm.message_type AS last_message_type,
              lm.sender_id AS last_message_sender_id,
              lm.deleted_at AS last_message_deleted_at,
              COALESCE(cm.is_locked, FALSE) AS is_locked,
              cm.locked_at,
              (
                SELECT COUNT(*) FROM messages m
                WHERE m.conversation_id = c.id
                  AND m.sender_id <> $1
                  AND m.deleted_at IS NULL
                  AND (cm.last_read_at IS NULL OR m.created_at > cm.last_read_at)
                  AND (cm.cleared_at IS NULL OR m.created_at > cm.cleared_at)
                  AND NOT EXISTS (
                    SELECT 1 FROM deleted_messages dm
                    WHERE dm.message_id = m.id AND dm.user_id = $1
                  )
              ) AS unread_count,
              peer_u.id AS peer_id,
              COALESCE(peer_nick.nickname, peer_p.display_name) AS peer_display_name,
              peer_p.unique_handle AS peer_handle,
              peer_p.avatar_object_key AS peer_avatar_key,
              peer_pr.is_online AS peer_is_online,
              peer_pr.last_seen_at AS peer_last_seen_at,
              peer_p.show_online_status AS peer_show_online,
              peer_p.show_last_seen AS peer_show_last_seen,
              COALESCE(peer_p.last_seen_visibility, 'everyone') AS peer_last_seen_visibility,
              COALESCE(peer_p.last_seen_except_ids, '[]'::jsonb) AS peer_last_seen_except_ids,
              EXISTS(SELECT 1 FROM contacts tc WHERE tc.owner_id = peer_u.id AND tc.contact_user_id = $1) AS viewer_in_peer_contacts,
              (SELECT COUNT(*) FROM conversation_members m2 WHERE m2.conversation_id = c.id AND m2.left_at IS NULL) AS member_count
       FROM conversation_members cm
       JOIN conversations c ON c.id = cm.conversation_id
       LEFT JOIN messages lm ON lm.id = c.last_message_id
         AND (cm.cleared_at IS NULL OR lm.created_at > cm.cleared_at)
         AND NOT EXISTS (
           SELECT 1 FROM deleted_messages dm
           WHERE dm.message_id = lm.id AND dm.user_id = $1
         )
       LEFT JOIN LATERAL (
         SELECT cm2.user_id
         FROM conversation_members cm2
         WHERE cm2.conversation_id = c.id AND c.type = 'direct' AND cm2.user_id <> $1
         LIMIT 1
       ) peer_ref ON TRUE
       LEFT JOIN users peer_u ON peer_u.id = peer_ref.user_id
       LEFT JOIN user_profiles peer_p ON peer_p.user_id = peer_u.id
       LEFT JOIN contacts peer_nick ON peer_nick.owner_id = $1 AND peer_nick.contact_user_id = peer_u.id
       LEFT JOIN user_presence peer_pr ON peer_pr.user_id = peer_u.id
       WHERE cm.user_id = $1 AND cm.left_at IS NULL
       ORDER BY COALESCE(c.last_message_at, c.created_at) DESC`,
      [userId]
    );

    const conversations = await Promise.all(
      result.rows.map(async (r) => {
        const displayTitle = r.type === 'group' ? r.title || 'Group Chat' : r.peer_display_name || 'Private Chat';
        const avatarKey = r.type === 'group' ? r.avatar_object_key : r.peer_avatar_key;
        const avatarUrl =
          avatarKey && isStorageConfigured
            ? await createPresignedDownloadUrl({ objectKey: avatarKey }).catch(() => null)
            : null;
        return {
          id: r.id,
          type: r.type,
          title: displayTitle,
          description: r.description,
          avatarUrl,
          lastMessageAt: r.last_message_at,
          lastMessage: r.last_message_id
            ? {
                id: r.last_message_id,
                body: r.last_message_deleted_at ? 'This message was deleted' : r.last_message_body,
                messageType: r.last_message_type,
                senderId: r.last_message_sender_id,
                deleted: Boolean(r.last_message_deleted_at),
              }
            : null,
          unreadCount: Number(r.unread_count),
          memberCount: Number(r.member_count),
          isLocked: Boolean(r.is_locked),
          lockedAt: r.locked_at,
          peer:
            r.type === 'direct' && r.peer_id
              ? {
                  id: r.peer_id,
                  displayName: r.peer_display_name,
                  uniqueHandle: r.peer_handle,
                  isOnline: r.peer_show_online ? Boolean(r.peer_is_online) : false,
                  lastSeenAt: canViewerSeeLastSeen({
                    viewerId: userId,
                    targetShowLastSeen: r.peer_show_last_seen,
                    targetVisibility: r.peer_last_seen_visibility,
                    targetExceptIds: r.peer_last_seen_except_ids,
                    isInTargetContacts: Boolean(r.viewer_in_peer_contacts),
                  })
                    ? r.peer_last_seen_at
                    : null,
                }
              : null,
        };
      })
    );

    const lockedCount = conversations.filter((c) => c.isLocked).length;
    let filtered = conversations;
    if (lockedParam === 'true') {
      filtered = filtered.filter((c) => c.isLocked);
    } else if (lockedParam === 'false') {
      filtered = filtered.filter((c) => !c.isLocked);
    }
    if (q) {
      filtered = filtered.filter((c) => c.title.toLowerCase().includes(q.toLowerCase()));
    }

    res.json({ conversations: filtered, lockedCount });
  })
);

// POST /api/conversations/direct
router.post(
  '/direct',
  asyncHandler(async (req, res) => {
    const schema = z.object({ peerUserId: z.string().uuid() });
    const { peerUserId } = schema.parse(req.body);
    if (peerUserId === req.user!.id) {
      throw new HttpError(400, 'Cannot create a direct chat with yourself.', 'INVALID_ACTION');
    }

    // Ensure target is active and not blocked either way
    const peerRes = await query(
      `SELECT u.id FROM users u
       WHERE u.id = $1 AND u.account_status = 'active' AND u.email_verified = TRUE
         AND NOT EXISTS (
           SELECT 1 FROM blocked_users b
           WHERE (b.blocker_id = $2 AND b.blocked_id = u.id)
              OR (b.blocker_id = u.id AND b.blocked_id = $2)
         )`,
      [peerUserId, req.user!.id]
    );
    if (peerRes.rows.length === 0) {
      throw new HttpError(404, 'User unavailable for messaging.', 'USER_UNAVAILABLE');
    }

    const pairKey = makeDirectPairKey(req.user!.id, peerUserId);

    const convId = await withTransaction(async (client) => {
      const existing = await client.query<{ id: string }>(
        'SELECT id FROM conversations WHERE direct_pair_key = $1',
        [pairKey]
      );
      if (existing.rows.length > 0) {
        // Ensure both members are active in the conversation
        await client.query(
          `UPDATE conversation_members SET left_at = NULL
           WHERE conversation_id = $1 AND user_id = ANY($2::uuid[])`,
          [existing.rows[0].id, [req.user!.id, peerUserId]]
        );
        return existing.rows[0].id;
      }

      const created = await client.query<{ id: string }>(
        `INSERT INTO conversations (type, direct_pair_key, created_by_user_id)
         VALUES ('direct', $1, $2)
         RETURNING id`,
        [pairKey, req.user!.id]
      );
      const id = created.rows[0].id;

      await client.query(
        `INSERT INTO conversation_members (conversation_id, user_id, role)
         VALUES ($1, $2, 'member'), ($1, $3, 'member')`,
        [id, req.user!.id, peerUserId]
      );

      return id;
    });

    res.status(201).json({ conversationId: convId });
  })
);

// POST /api/conversations/group
router.post(
  '/group',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      title: z.string().trim().min(2).max(80),
      description: z.string().trim().max(400).optional(),
      memberIds: z.array(z.string().uuid()).min(1).max(100),
    });
    const { title, description, memberIds } = schema.parse(req.body);
    const uniqueMemberIds = Array.from(new Set(memberIds.filter((id) => id !== req.user!.id)));

    if (uniqueMemberIds.length === 0) {
      throw new HttpError(400, 'Select at least one other approved member.', 'MEMBERS_REQUIRED');
    }

    const validRes = await query<{ id: string }>(
      `SELECT id FROM users WHERE id = ANY($1::uuid[]) AND account_status = 'active' AND email_verified = TRUE`,
      [uniqueMemberIds]
    );
    const validIds = validRes.rows.map((r) => r.id);
    if (validIds.length === 0) {
      throw new HttpError(400, 'No valid active users found.', 'NO_VALID_MEMBERS');
    }

    const convId = await withTransaction(async (client) => {
      const created = await client.query<{ id: string }>(
        `INSERT INTO conversations (type, title, description, created_by_user_id)
         VALUES ('group', $1, $2, $3)
         RETURNING id`,
        [title, description ?? null, req.user!.id]
      );
      const id = created.rows[0].id;

      await client.query(
        `INSERT INTO group_settings (conversation_id) VALUES ($1)`,
        [id]
      );

      await client.query(
        `INSERT INTO conversation_members (conversation_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
        [id, req.user!.id]
      );

      for (const mId of validIds) {
        await client.query(
          `INSERT INTO conversation_members (conversation_id, user_id, role)
           VALUES ($1, $2, 'member')
           ON CONFLICT DO NOTHING`,
          [id, mId]
        );
      }

      const sysMsg = await client.query<{ id: string }>(
        `INSERT INTO messages (conversation_id, sender_id, message_type, body)
         VALUES ($1, $2, 'system', $3)
         RETURNING id`,
        [id, req.user!.id, `${req.user!.displayName} created the group "${title}"`]
      );
      await client.query(
        `UPDATE conversations SET last_message_id = $1, last_message_at = NOW(), updated_at = NOW() WHERE id = $2`,
        [sysMsg.rows[0].id, id]
      );

      return id;
    });

    res.status(201).json({ conversationId: convId });
  })
);

// POST /api/conversations/saved (Telegram-style Saved Messages personal cloud chat)
router.post(
  '/saved',
  asyncHandler(async (req, res) => {
    const userId = req.user!.id;
    const pairKey = `saved:${userId}`;
    const existing = await query<{ id: string }>(
      `SELECT id FROM conversations WHERE direct_pair_key = $1`,
      [pairKey]
    );
    if (existing.rows.length > 0) {
      res.json({ conversationId: existing.rows[0].id, title: 'Saved Messages' });
      return;
    }
    const convId = await withTransaction(async (client) => {
      const c = await client.query<{ id: string }>(
        `INSERT INTO conversations (type, direct_pair_key, title, description, created_by_user_id)
         VALUES ('group', $1, 'Saved Messages', 'Your personal private cloud for notes, photos & links', $2)
         RETURNING id`,
        [pairKey, userId]
      );
      await client.query(
        `INSERT INTO conversation_members (conversation_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
        [c.rows[0].id, userId]
      );
      return c.rows[0].id;
    });
    res.status(201).json({ conversationId: convId, title: 'Saved Messages' });
  })
);

// POST /api/conversations/:id/pin (WhatsApp-style pin/unpin message)
router.post(
  '/:id/pin',
  asyncHandler(async (req, res) => {
    const convId = req.params.id;
    if (!(await isConversationMember(convId, req.user!.id))) {
      throw new HttpError(403, 'Not authorized.', 'FORBIDDEN');
    }
    const schema = z.object({ messageId: z.string().uuid().nullable() });
    const { messageId } = schema.parse(req.body);

    let pinnedMessage: { id: string; body: string; messageType: string } | null = null;
    if (messageId) {
      const msgRes = await query<{ id: string; body: string; message_type: string }>(
        `SELECT id, body, message_type FROM messages WHERE id = $1 AND conversation_id = $2 AND deleted_at IS NULL`,
        [messageId, convId]
      );
      if (msgRes.rows.length === 0) {
        throw new HttpError(404, 'Message not found in this conversation.', 'NOT_FOUND');
      }
      pinnedMessage = {
        id: msgRes.rows[0].id,
        body: msgRes.rows[0].body,
        messageType: msgRes.rows[0].message_type,
      };
    }

    await query(
      `UPDATE conversations SET pinned_message_id = $1, updated_at = NOW() WHERE id = $2`,
      [messageId, convId]
    );

    const membersRes = await query<{ user_id: string }>(
      `SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND left_at IS NULL`,
      [convId]
    );
    emitToUsers(
      membersRes.rows.map((r) => r.user_id),
      { type: 'conversation:pinned', conversationId: convId, pinnedMessage }
    );
    res.json({ pinnedMessage });
  })
);

// PATCH /api/conversations/:id/disappearing (WhatsApp-style disappearing messages timer)
router.patch(
  '/:id/disappearing',
  asyncHandler(async (req, res) => {
    const convId = req.params.id;
    if (!(await isConversationMember(convId, req.user!.id))) {
      throw new HttpError(403, 'Not authorized.', 'FORBIDDEN');
    }
    const schema = z.object({ seconds: z.number().int().min(60).max(2592000).nullable() });
    const { seconds } = schema.parse(req.body);
    await query(
      `UPDATE conversations SET disappearing_seconds = $1, updated_at = NOW() WHERE id = $2`,
      [seconds, convId]
    );
    const membersRes = await query<{ user_id: string }>(
      `SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND left_at IS NULL`,
      [convId]
    );
    emitToUsers(
      membersRes.rows.map((r) => r.user_id),
      { type: 'conversation:disappearing', conversationId: convId, disappearingSeconds: seconds }
    );
    res.json({ disappearingSeconds: seconds });
  })
);

// GET /api/conversations/:id
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const convId = req.params.id;
    const member = await isConversationMember(convId, req.user!.id);
    if (!member) {
      throw new HttpError(403, 'Not authorized to view this conversation.', 'FORBIDDEN');
    }

    const convRes = await query(
      `SELECT c.id, c.type, c.title, c.description, c.avatar_object_key, c.created_at, c.last_message_at,
              c.pinned_message_id, c.disappearing_seconds,
              pm.body AS pinned_message_body, pm.message_type AS pinned_message_type,
              gs.only_admins_can_send, gs.only_admins_can_edit_info, gs.only_admins_can_add_members,
              COALESCE(cm.is_locked, FALSE) AS is_locked
       FROM conversations c
       LEFT JOIN messages pm ON pm.id = c.pinned_message_id AND pm.deleted_at IS NULL
       LEFT JOIN group_settings gs ON gs.conversation_id = c.id
       LEFT JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = $2
       WHERE c.id = $1`,
      [convId, req.user!.id]
    );
    if (convRes.rows.length === 0) {
      throw new HttpError(404, 'Conversation not found.', 'NOT_FOUND');
    }

    const membersRes = await query(
      `SELECT u.id, p.display_name, c_nick.nickname, p.unique_handle, p.avatar_object_key,
              cm.role, cm.joined_at,
              COALESCE(pr.is_online, FALSE) AS is_online,
              pr.last_seen_at,
              p.show_online_status, p.show_last_seen,
              COALESCE(p.last_seen_visibility, 'everyone') AS last_seen_visibility,
              COALESCE(p.last_seen_except_ids, '[]'::jsonb) AS last_seen_except_ids,
              EXISTS(SELECT 1 FROM contacts tc WHERE tc.owner_id = u.id AND tc.contact_user_id = $2) AS viewer_in_target_contacts
       FROM conversation_members cm
       JOIN users u ON u.id = cm.user_id
       JOIN user_profiles p ON p.user_id = u.id
       LEFT JOIN contacts c_nick ON c_nick.owner_id = $2 AND c_nick.contact_user_id = u.id
       LEFT JOIN user_presence pr ON pr.user_id = u.id
       WHERE cm.conversation_id = $1 AND cm.left_at IS NULL
       ORDER BY cm.role DESC, p.display_name ASC`,
      [convId, req.user!.id]
    );

    const viewerPrefRes = await query<{ show_online_status: boolean; show_last_seen: boolean }>(
      `SELECT show_online_status, show_last_seen FROM user_profiles WHERE user_id = $1`,
      [req.user!.id]
    );
    const viewerShowOnline = viewerPrefRes.rows[0]?.show_online_status ?? true;
    const viewerShowLastSeen = viewerPrefRes.rows[0]?.show_last_seen ?? true;

    const members = await Promise.all(
      membersRes.rows.map(async (m) => ({
        id: m.id,
        displayName: m.nickname || m.display_name,
        realDisplayName: m.display_name,
        nickname: m.nickname || null,
        uniqueHandle: m.unique_handle,
        role: m.role,
        joinedAt: m.joined_at,
        avatarUrl:
          m.avatar_object_key && isStorageConfigured
            ? await createPresignedDownloadUrl({ objectKey: m.avatar_object_key }).catch(() => null)
            : null,
        // WhatsApp-style reciprocal + granular privacy
        isOnline: viewerShowOnline && m.show_online_status ? Boolean(m.is_online) : false,
        lastSeenAt:
          viewerShowLastSeen &&
          canViewerSeeLastSeen({
            viewerId: req.user!.id,
            targetShowLastSeen: m.show_last_seen,
            targetVisibility: m.last_seen_visibility,
            targetExceptIds: m.last_seen_except_ids,
            isInTargetContacts: Boolean(m.viewer_in_target_contacts),
          })
            ? m.last_seen_at
            : null,
      }))
    );

    res.json({ conversation: convRes.rows[0], members });
  })
);

// POST /api/conversations/:id/lock (toggle WhatsApp-style hidden/locked chat for current user)
router.post(
  '/:id/lock',
  asyncHandler(async (req, res) => {
    const convId = req.params.id;
    const schema = z.object({ locked: z.boolean() });
    const { locked } = schema.parse(req.body);

    const updated = await query<{ is_locked: boolean; locked_at: Date | null }>(
      `UPDATE conversation_members
       SET is_locked = $3,
           locked_at = CASE WHEN $3 THEN NOW() ELSE NULL END
       WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL
       RETURNING is_locked, locked_at`,
      [convId, req.user!.id, locked]
    );

    if (updated.rows.length === 0) {
      throw new HttpError(403, 'Not a member of this conversation.', 'FORBIDDEN');
    }

    res.json({
      conversationId: convId,
      isLocked: updated.rows[0].is_locked,
      lockedAt: updated.rows[0].locked_at,
    });
  })
);

// POST /api/conversations/:id/read
router.post(
  '/:id/read',
  asyncHandler(async (req, res) => {
    const convId = req.params.id;
    const member = await isConversationMember(convId, req.user!.id);
    if (!member) {
      throw new HttpError(403, 'Not authorized.', 'FORBIDDEN');
    }

    const latest = await query<{ id: string }>(
      `SELECT id FROM messages WHERE conversation_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [convId]
    );
    const latestId = latest.rows[0]?.id ?? null;

    await withTransaction(async (client) => {
      await client.query(
        `UPDATE conversation_members
         SET last_read_at = NOW(), last_read_message_id = COALESCE($3, last_read_message_id)
         WHERE conversation_id = $1 AND user_id = $2`,
        [convId, req.user!.id, latestId]
      );

      await client.query(
        `INSERT INTO message_receipts (message_id, user_id, status, delivered_at, read_at, updated_at)
         SELECT m.id, $2, 'read', NOW(), NOW(), NOW()
         FROM messages m
         WHERE m.conversation_id = $1 AND m.sender_id <> $2
         ON CONFLICT (message_id, user_id)
         DO UPDATE SET status = 'read', read_at = COALESCE(message_receipts.read_at, NOW()), updated_at = NOW()`,
        [convId, req.user!.id]
      );
    });

    // Broadcast live blue double-ticks (read receipt) to other conversation members
    const membersRes = await query<{ user_id: string }>(
      `SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND user_id <> $2 AND left_at IS NULL`,
      [convId, req.user!.id]
    );
    if (membersRes.rows.length > 0) {
      emitToUsers(
        membersRes.rows.map((r) => r.user_id),
        {
          type: 'message:read',
          conversationId: convId,
          readBy: req.user!.id,
          lastReadMessageId: latestId,
        }
      );
    }

    res.json({ ok: true, lastReadMessageId: latestId });
  })
);

// POST /api/conversations/:id/members (add member to group)
router.post(
  '/:id/members',
  asyncHandler(async (req, res) => {
    const convId = req.params.id;
    const schema = z.object({ userId: z.string().uuid() });
    const { userId } = schema.parse(req.body);

    const roleRes = await query<{ role: string; type: string }>(
      `SELECT cm.role, c.type FROM conversation_members cm
       JOIN conversations c ON c.id = cm.conversation_id
       WHERE cm.conversation_id = $1 AND cm.user_id = $2 AND cm.left_at IS NULL`,
      [convId, req.user!.id]
    );
    if (roleRes.rows.length === 0 || roleRes.rows[0].type !== 'group') {
      throw new HttpError(403, 'Not authorized to manage this group.', 'FORBIDDEN');
    }

    await query(
      `INSERT INTO conversation_members (conversation_id, user_id, role, left_at)
       VALUES ($1, $2, 'member', NULL)
       ON CONFLICT (conversation_id, user_id) DO UPDATE SET left_at = NULL`,
      [convId, userId]
    );
    res.status(201).json({ message: 'Member added to group.' });
  })
);

// POST /api/conversations/:id/clear (clear all messages for current user only)
router.post(
  '/:id/clear',
  asyncHandler(async (req, res) => {
    const convId = req.params.id;
    if (!(await isConversationMember(convId, req.user!.id))) {
      throw new HttpError(403, 'Not a member of this conversation.', 'FORBIDDEN');
    }
    await query(
      `UPDATE conversation_members
       SET cleared_at = NOW(), last_read_at = NOW()
       WHERE conversation_id = $1 AND user_id = $2`,
      [convId, req.user!.id]
    );
    res.json({ ok: true, message: 'Chat cleared.' });
  })
);

// DELETE /api/conversations/:id (clear & delete chat from current user's list)
router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const convId = req.params.id;
    const memberRes = await query(
      `SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2`,
      [convId, req.user!.id]
    );
    if (memberRes.rows.length === 0) {
      throw new HttpError(404, 'Conversation not found.', 'NOT_FOUND');
    }
    await query(
      `UPDATE conversation_members
       SET cleared_at = NOW(), last_read_at = NOW(), left_at = NOW()
       WHERE conversation_id = $1 AND user_id = $2`,
      [convId, req.user!.id]
    );
    res.json({ ok: true, message: 'Chat deleted.' });
  })
);

// DELETE /api/conversations/:id/members/:userId (leave or remove from group)
router.delete(
  '/:id/members/:userId',
  asyncHandler(async (req, res) => {
    const convId = req.params.id;
    const targetId = req.params.userId;

    const actorRes = await query<{ role: string }>(
      `SELECT role FROM conversation_members
       WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL`,
      [convId, req.user!.id]
    );
    if (actorRes.rows.length === 0) {
      throw new HttpError(403, 'Not a member of this conversation.', 'FORBIDDEN');
    }

    const isSelf = targetId === req.user!.id;
    const isGroupAdmin = actorRes.rows[0].role === 'owner' || actorRes.rows[0].role === 'admin';
    if (!isSelf && !isGroupAdmin) {
      throw new HttpError(403, 'Only group admins can remove other members.', 'FORBIDDEN');
    }

    await query(
      `UPDATE conversation_members SET left_at = NOW() WHERE conversation_id = $1 AND user_id = $2`,
      [convId, targetId]
    );
    res.json({ message: isSelf ? 'Left group.' : 'Member removed.' });
  })
);

export default router;
