import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool';
import { createLiveKitCallToken } from '../lib/livekit';
import { sendPushToUsers } from '../lib/push';
import { authenticate, requireActive } from '../middleware/auth';
import { asyncHandler, HttpError } from '../middleware/error';
import { emitToUsers } from '../ws/server';

const router = Router();
router.use(authenticate, requireActive);

// GET /api/calls/history
router.get(
  '/history',
  asyncHandler(async (req, res) => {
    const userId = req.user!.id;
    const result = await query(
      `SELECT c.id, c.conversation_id, c.caller_id, c.callee_id, c.call_type, c.room_name,
              c.status, c.started_at, c.ended_at, c.duration_seconds, c.end_reason, c.created_at,
              cp.display_name AS caller_name,
              tp.display_name AS callee_name
       FROM calls c
       LEFT JOIN user_profiles cp ON cp.user_id = c.caller_id
       LEFT JOIN user_profiles tp ON tp.user_id = c.callee_id
       WHERE c.caller_id = $1 OR c.callee_id = $1
       ORDER BY c.created_at DESC
       LIMIT 100`,
      [userId]
    );
    res.json({ calls: result.rows });
  })
);

// POST /api/calls/initiate
router.post(
  '/initiate',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      calleeId: z.string().uuid(),
      conversationId: z.string().uuid().optional().nullable(),
      callType: z.enum(['audio', 'video']),
    });
    const data = schema.parse(req.body);
    if (data.calleeId === req.user!.id) {
      throw new HttpError(400, 'Cannot call yourself.', 'INVALID_ACTION');
    }

    const peerRes = await query<{ id: string; display_name: string }>(
      `SELECT u.id, p.display_name
       FROM users u
       JOIN user_profiles p ON p.user_id = u.id
       WHERE u.id = $1 AND u.account_status = 'active' AND u.email_verified = TRUE
         AND NOT EXISTS (
           SELECT 1 FROM blocked_users b
           WHERE (b.blocker_id = $2 AND b.blocked_id = u.id)
              OR (b.blocker_id = u.id AND b.blocked_id = $2)
         )`,
      [data.calleeId, req.user!.id]
    );
    if (peerRes.rows.length === 0) {
      throw new HttpError(404, 'User unavailable for calling.', 'USER_UNAVAILABLE');
    }

    const roomName = `mitrachat-${crypto.randomUUID()}`;
    const call = await withTransaction(async (client) => {
      const cRes = await client.query<{
        id: string;
        room_name: string;
        call_type: 'audio' | 'video';
        status: string;
        created_at: Date;
      }>(
        `INSERT INTO calls (conversation_id, caller_id, callee_id, call_type, room_name, status)
         VALUES ($1, $2, $3, $4, $5, 'ringing')
         RETURNING id, room_name, call_type, status, created_at`,
        [data.conversationId ?? null, req.user!.id, data.calleeId, data.callType, roomName]
      );
      const created = cRes.rows[0];
      await client.query(
        `INSERT INTO call_participants (call_id, user_id, role, status, joined_at)
         VALUES ($1, $2, 'caller', 'joined', NOW()), ($1, $3, 'callee', 'ringing', NULL)`,
        [created.id, req.user!.id, data.calleeId]
      );
      return created;
    });

    const livekit = await createLiveKitCallToken({
      roomName: call.room_name,
      userId: req.user!.id,
      displayName: req.user!.displayName,
      callType: data.callType,
    });

    // Notify callee via WebSocket & Push
    emitToUsers([data.calleeId], {
      type: 'call:incoming',
      call: {
        id: call.id,
        roomName: call.room_name,
        callType: call.call_type,
        conversationId: data.conversationId ?? null,
        caller: {
          id: req.user!.id,
          displayName: req.user!.displayName,
        },
        createdAt: call.created_at,
      },
    });

    sendPushToUsers({
      userIds: [data.calleeId],
      title: `Incoming ${data.callType === 'video' ? 'Video' : 'Audio'} Call`,
      body: `${req.user!.displayName} is calling you on MitraChat`,
      channelId: 'calls',
      data: { type: 'incoming_call', callId: call.id, callType: data.callType, callerName: req.user!.displayName },
    }).catch(() => {});

    res.status(201).json({
      call: {
        id: call.id,
        roomName: call.room_name,
        callType: call.call_type,
        status: call.status,
        calleeName: peerRes.rows[0].display_name,
      },
      livekit,
    });
  })
);

// POST /api/calls/:id/accept
router.post(
  '/:id/accept',
  asyncHandler(async (req, res) => {
    const callRes = await query<{
      id: string;
      caller_id: string;
      callee_id: string;
      call_type: 'audio' | 'video';
      room_name: string;
      status: string;
    }>(`SELECT id, caller_id, callee_id, call_type, room_name, status FROM calls WHERE id = $1`, [req.params.id]);

    if (callRes.rows.length === 0) {
      throw new HttpError(404, 'Call not found.', 'NOT_FOUND');
    }
    const call = callRes.rows[0];
    if (call.callee_id !== req.user!.id) {
      throw new HttpError(403, 'Not authorized to accept this call.', 'FORBIDDEN');
    }

    await withTransaction(async (client) => {
      await client.query(
        `UPDATE calls SET status = 'active', started_at = COALESCE(started_at, NOW()) WHERE id = $1`,
        [call.id]
      );
      await client.query(
        `UPDATE call_participants SET status = 'joined', joined_at = NOW() WHERE call_id = $1 AND user_id = $2`,
        [call.id, req.user!.id]
      );
    });

    const livekit = await createLiveKitCallToken({
      roomName: call.room_name,
      userId: req.user!.id,
      displayName: req.user!.displayName,
      callType: call.call_type,
    });

    emitToUsers([call.caller_id], {
      type: 'call:accepted',
      callId: call.id,
      roomName: call.room_name,
      acceptedBy: req.user!.id,
    });

    res.json({ callId: call.id, roomName: call.room_name, callType: call.call_type, livekit });
  })
);

// POST /api/calls/:id/reject
router.post(
  '/:id/reject',
  asyncHandler(async (req, res) => {
    const callRes = await query<{ id: string; caller_id: string; callee_id: string }>(
      `SELECT id, caller_id, callee_id FROM calls WHERE id = $1`,
      [req.params.id]
    );
    if (callRes.rows.length === 0) {
      throw new HttpError(404, 'Call not found.', 'NOT_FOUND');
    }
    const call = callRes.rows[0];
    if (call.callee_id !== req.user!.id && call.caller_id !== req.user!.id) {
      throw new HttpError(403, 'Not authorized.', 'FORBIDDEN');
    }

    await withTransaction(async (client) => {
      await client.query(
        `UPDATE calls SET status = 'rejected', ended_at = NOW(), end_reason = 'rejected' WHERE id = $1`,
        [call.id]
      );
      await client.query(
        `UPDATE call_participants SET status = 'declined', left_at = NOW() WHERE call_id = $1 AND user_id = $2`,
        [call.id, req.user!.id]
      );
    });

    emitToUsers([call.caller_id, call.callee_id], {
      type: 'call:rejected',
      callId: call.id,
      rejectedBy: req.user!.id,
    });

    res.json({ ok: true, status: 'rejected' });
  })
);

// POST /api/calls/:id/end
router.post(
  '/:id/end',
  asyncHandler(async (req, res) => {
    const callRes = await query<{
      id: string;
      caller_id: string;
      callee_id: string;
      status: string;
      started_at: Date | null;
    }>(`SELECT id, caller_id, callee_id, status, started_at FROM calls WHERE id = $1`, [req.params.id]);

    if (callRes.rows.length === 0) {
      throw new HttpError(404, 'Call not found.', 'NOT_FOUND');
    }
    const call = callRes.rows[0];
    if (call.caller_id !== req.user!.id && call.callee_id !== req.user!.id) {
      throw new HttpError(403, 'Not authorized.', 'FORBIDDEN');
    }

    const durationSeconds = call.started_at
      ? Math.max(0, Math.round((Date.now() - new Date(call.started_at).getTime()) / 1000))
      : 0;
    const finalStatus = call.status === 'ringing' ? 'missed' : 'ended';

    await withTransaction(async (client) => {
      await client.query(
        `UPDATE calls SET status = $2, ended_at = NOW(), duration_seconds = $3, end_reason = 'hangup' WHERE id = $1`,
        [call.id, finalStatus, durationSeconds]
      );
      await client.query(
        `UPDATE call_participants SET status = 'left', left_at = NOW() WHERE call_id = $1 AND left_at IS NULL`,
        [call.id]
      );
    });

    emitToUsers([call.caller_id, call.callee_id], {
      type: 'call:ended',
      callId: call.id,
      endedBy: req.user!.id,
      status: finalStatus,
      durationSeconds,
    });

    res.json({ ok: true, status: finalStatus, durationSeconds });
  })
);

export default router;
