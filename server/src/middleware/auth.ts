import { Request, Response, NextFunction } from 'express';
import { query } from '../db/pool';
import { verifyAccessToken } from '../lib/auth';

export interface AuthUser {
  id: string;
  sessionId: string;
  email: string;
  role: 'owner' | 'admin' | 'user';
  accountStatus: string;
  emailVerified: boolean;
  displayName: string;
  uniqueHandle: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export async function authenticate(req: Request, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
      return;
    }

    const token = authHeader.slice(7).trim();
    const payload = verifyAccessToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Invalid or expired token', code: 'INVALID_TOKEN' });
      return;
    }

    const result = await query<{
      id: string;
      email: string;
      role: 'owner' | 'admin' | 'user';
      account_status: string;
      email_verified: boolean;
      display_name: string;
      unique_handle: string;
      session_revoked: Date | null;
      session_expires: Date;
    }>(
      `SELECT u.id, u.email, u.role, u.account_status, u.email_verified,
              COALESCE(p.display_name, u.email) AS display_name,
              COALESCE(p.unique_handle, u.id::text) AS unique_handle,
              s.revoked_at AS session_revoked,
              s.expires_at AS session_expires
       FROM device_sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE s.id = $1 AND s.user_id = $2`,
      [payload.sid, payload.sub]
    );

    if (result.rows.length === 0) {
      res.status(401).json({ error: 'Session not found', code: 'SESSION_NOT_FOUND' });
      return;
    }

    const row = result.rows[0];
    if (row.session_revoked || new Date(row.session_expires).getTime() < Date.now()) {
      res.status(401).json({ error: 'Session expired or revoked', code: 'SESSION_EXPIRED' });
      return;
    }

    if (row.account_status === 'deactivated' || row.account_status === 'deleted' || row.account_status === 'rejected') {
      res.status(403).json({ error: 'Account is not active', code: 'ACCOUNT_INACTIVE' });
      return;
    }

    // Best-effort touch last_active_at (non-blocking)
    query('UPDATE device_sessions SET last_active_at = NOW() WHERE id = $1', [payload.sid]).catch(() => {});

    req.user = {
      id: row.id,
      sessionId: payload.sid,
      email: row.email,
      role: row.role,
      accountStatus: row.account_status,
      emailVerified: row.email_verified,
      displayName: row.display_name,
      uniqueHandle: row.unique_handle,
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function requireActive(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
    return;
  }
  if (req.user.accountStatus !== 'active') {
    res.status(403).json({
      error: 'Your account is pending admin approval.',
      code: 'PENDING_APPROVAL',
    });
    return;
  }
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
    return;
  }
  if (req.user.role !== 'owner' && req.user.role !== 'admin') {
    res.status(403).json({ error: 'Admin access required', code: 'FORBIDDEN' });
    return;
  }
  next();
}

export async function isConversationMember(conversationId: string, userId: string): Promise<boolean> {
  const res = await query(
    `SELECT 1 FROM conversation_members
     WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL`,
    [conversationId, userId]
  );
  return res.rows.length > 0;
}
