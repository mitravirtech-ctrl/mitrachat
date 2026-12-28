import { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { query } from '../db/pool';
import { verifyAccessToken } from '../lib/auth';

interface AuthedSocket extends WebSocket {
  userId?: string;
  sessionId?: string;
  isAlive?: boolean;
}

const userSockets = new Map<string, Set<AuthedSocket>>();

export function isUserOnline(userId: string): boolean {
  const set = userSockets.get(userId);
  if (!set || set.size === 0) return false;
  for (const ws of set) {
    if (ws.readyState === WebSocket.OPEN) return true;
  }
  return false;
}

export function emitToUsers(userIds: string[], payload: Record<string, unknown>) {
  const raw = JSON.stringify(payload);
  for (const uid of userIds) {
    const set = userSockets.get(uid);
    if (!set) continue;
    for (const ws of set) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(raw);
      }
    }
  }
}

async function broadcastPresence(userId: string, isOnline: boolean) {
  const peersRes = await query<{ user_id: string }>(
    `SELECT DISTINCT cm2.user_id
     FROM conversation_members cm1
     JOIN conversation_members cm2 ON cm2.conversation_id = cm1.conversation_id
     WHERE cm1.user_id = $1 AND cm2.user_id <> $1 AND cm1.left_at IS NULL AND cm2.left_at IS NULL`,
    [userId]
  );
  const peerIds = peersRes.rows.map((r) => r.user_id);
  if (peerIds.length > 0) {
    emitToUsers(peerIds, {
      type: 'presence:update',
      userId,
      isOnline,
      lastSeenAt: new Date().toISOString(),
    });
  }
}

export function attachWebSocketServer(server: HttpServer) {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', async (ws: AuthedSocket, req) => {
    try {
      const url = new URL(req.url ?? '', 'http://localhost');
      const token = url.searchParams.get('token');
      if (!token) {
        ws.close(4001, 'Missing auth token');
        return;
      }
      const payload = verifyAccessToken(token);
      if (!payload) {
        ws.close(4001, 'Invalid auth token');
        return;
      }

      const sessionRes = await query(
        `SELECT s.id FROM device_sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.id = $1 AND s.user_id = $2
           AND s.revoked_at IS NULL AND s.expires_at > NOW()
           AND u.account_status = 'active'`,
        [payload.sid, payload.sub]
      );
      if (sessionRes.rows.length === 0) {
        ws.close(4003, 'Session inactive');
        return;
      }

      ws.userId = payload.sub;
      ws.sessionId = payload.sid;
      ws.isAlive = true;

      if (!userSockets.has(payload.sub)) {
        userSockets.set(payload.sub, new Set());
      }
      userSockets.get(payload.sub)!.add(ws);

      const count = userSockets.get(payload.sub)!.size;
      await query(
        `INSERT INTO user_presence (user_id, is_online, active_connections, last_seen_at, updated_at)
         VALUES ($1, TRUE, $2, NOW(), NOW())
         ON CONFLICT (user_id)
         DO UPDATE SET is_online = TRUE, active_connections = $2, updated_at = NOW()`,
        [payload.sub, count]
      );
      broadcastPresence(payload.sub, true).catch(() => {});

      // Mark any pending 'sent' messages for this user as 'delivered' and notify senders LIVE
      query<{ message_id: string; conversation_id: string; sender_id: string }>(
        `UPDATE message_receipts r
         SET status = 'delivered', delivered_at = COALESCE(r.delivered_at, NOW()), updated_at = NOW()
         FROM messages m
         WHERE r.message_id = m.id
           AND r.user_id = $1
           AND r.status = 'sent'
         RETURNING r.message_id, m.conversation_id, m.sender_id`,
        [payload.sub]
      )
        .then((delivRes) => {
          const byConv = new Map<string, Set<string>>();
          for (const row of delivRes.rows) {
            if (!byConv.has(row.conversation_id)) byConv.set(row.conversation_id, new Set());
            byConv.get(row.conversation_id)!.add(row.sender_id);
          }
          for (const [conversationId, senderSet] of byConv.entries()) {
            emitToUsers(Array.from(senderSet), {
              type: 'message:delivered',
              conversationId,
              userId: payload.sub,
            });
          }
        })
        .catch(() => {});

      ws.send(JSON.stringify({ type: 'connected', userId: payload.sub }));

      ws.on('pong', () => {
        ws.isAlive = true;
      });

      ws.on('message', async (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as {
            type: string;
            conversationId?: string;
            isTyping?: boolean;
          };

          if (msg.type === 'typing' && msg.conversationId && ws.userId) {
            const membersRes = await query<{ user_id: string }>(
              `SELECT user_id FROM conversation_members
               WHERE conversation_id = $1 AND user_id <> $2 AND left_at IS NULL`,
              [msg.conversationId, ws.userId]
            );
            emitToUsers(
              membersRes.rows.map((r) => r.user_id),
              {
                type: 'typing',
                conversationId: msg.conversationId,
                userId: ws.userId,
                isTyping: Boolean(msg.isTyping),
              }
            );
          }

          if (msg.type === 'ping') {
            ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
          }
        } catch {
          // Ignore malformed client frames
        }
      });

      ws.on('close', async () => {
        if (!ws.userId) return;
        const set = userSockets.get(ws.userId);
        if (set) {
          set.delete(ws);
          if (set.size === 0) {
            userSockets.delete(ws.userId);
            await query(
              `UPDATE user_presence
               SET is_online = FALSE, active_connections = 0, last_seen_at = NOW(), updated_at = NOW()
               WHERE user_id = $1`,
              [ws.userId]
            ).catch(() => {});
            broadcastPresence(ws.userId, false).catch(() => {});
          } else {
            await query(
              `UPDATE user_presence SET active_connections = $2, updated_at = NOW() WHERE user_id = $1`,
              [ws.userId, set.size]
            ).catch(() => {});
          }
        }
      });
    } catch {
      ws.close(4000, 'WebSocket auth error');
    }
  });

  const interval = setInterval(() => {
    for (const client of wss.clients) {
      const ws = client as AuthedSocket;
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 30_000);

  wss.on('close', () => clearInterval(interval));
  console.log('[ws] WebSocket server attached at /ws');
  return wss;
}
