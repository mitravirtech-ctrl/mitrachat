import { Router } from 'express';
import { query, withTransaction } from '../db/pool';
import {
  hashPassword,
  verifyPassword,
  generateHandle,
  generateSixDigitCode,
  sha256,
  signAccessToken,
  generateSessionToken,
} from '../lib/auth';
import {
  registerSchema,
  loginSchema,
  verifyEmailSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from '../lib/validation';
import { sendVerificationEmail, sendPasswordResetEmail } from '../lib/email';
import { createPresignedDownloadUrl } from '../lib/storage';
import { isStorageConfigured, env } from '../config/env';
import { authenticate } from '../middleware/auth';
import { asyncHandler, HttpError } from '../middleware/error';
import { authRateLimiter } from '../middleware/rateLimit';

const router = Router();

async function createSessionForUser(params: {
  userId: string;
  role: 'owner' | 'admin' | 'user';
  deviceName?: string;
  platform?: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  const rawToken = generateSessionToken();
  const tokenHash = sha256(rawToken);
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);

  const sessionRes = await query<{ id: string }>(
    `INSERT INTO device_sessions (user_id, token_hash, device_name, platform, ip_address, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id`,
    [
      params.userId,
      tokenHash,
      params.deviceName ?? 'MitraChat App',
      params.platform ?? 'android',
      params.ipAddress ?? null,
      params.userAgent ?? null,
      expiresAt,
    ]
  );

  const sessionId = sessionRes.rows[0].id;
  const accessToken = signAccessToken({
    sub: params.userId,
    sid: sessionId,
    role: params.role,
  });

  return { accessToken, sessionId, expiresAt };
}

async function issueEmailToken(userId: string, purpose: 'verify_email' | 'reset_password', ttlMinutes: number) {
  const code = generateSixDigitCode();
  const tokenHash = sha256(`${userId}:${purpose}:${code}`);
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

  await query(
    `UPDATE email_tokens SET consumed_at = NOW()
     WHERE user_id = $1 AND purpose = $2 AND consumed_at IS NULL`,
    [userId, purpose]
  );

  await query(
    `INSERT INTO email_tokens (user_id, purpose, token_hash, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [userId, purpose, tokenHash, expiresAt]
  );

  return code;
}

async function serializeUser(userId: string) {
  const res = await query<{
    id: string;
    email: string;
    role: 'owner' | 'admin' | 'user';
    account_status: string;
    email_verified: boolean;
    created_at: Date;
    unique_handle: string;
    display_name: string;
    bio: string;
    avatar_object_key: string | null;
    show_last_seen: boolean;
    show_online_status: boolean;
    show_read_receipts: boolean;
    is_private_account: boolean;
    allow_profile_photo_visibility: string;
  }>(
    `SELECT u.id, u.email, u.role, u.account_status, u.email_verified, u.created_at,
            p.unique_handle, p.display_name, p.bio, p.avatar_object_key,
            p.show_last_seen, p.show_online_status, p.show_read_receipts,
            COALESCE(p.is_private_account, FALSE) AS is_private_account,
            p.allow_profile_photo_visibility
     FROM users u
     JOIN user_profiles p ON p.user_id = u.id
     WHERE u.id = $1`,
    [userId]
  );
  if (res.rows.length === 0) return null;
  const r = res.rows[0];
  let avatarUrl: string | null = null;
  if (r.avatar_object_key && isStorageConfigured) {
    avatarUrl = await createPresignedDownloadUrl({ objectKey: r.avatar_object_key }).catch(() => null);
  }
  return {
    id: r.id,
    email: r.email,
    role: r.role,
    accountStatus: r.account_status,
    emailVerified: r.email_verified,
    createdAt: r.created_at,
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
  };
}

// POST /api/auth/register (invite-only OR admin approval request)
router.post(
  '/register',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const data = registerSchema.parse(req.body);
    const email = data.email.toLowerCase();

    const existing = await query('SELECT id FROM users WHERE LOWER(email) = $1', [email]);
    if (existing.rows.length > 0) {
      throw new HttpError(409, 'An account with this email already exists.', 'EMAIL_EXISTS');
    }

    const passwordHash = await hashPassword(data.password);
    const handle = data.uniqueHandle ?? generateHandle(data.displayName);

    const hasInviteCode = Boolean(data.inviteCode && data.inviteCode.trim().length > 0);
    if (!hasInviteCode && !data.requestAccess) {
      throw new HttpError(
        403,
        'MitraChat is private and invite-only. Provide a valid invitation code or request admin approval.',
        'INVITE_REQUIRED'
      );
    }
    if (!hasInviteCode && data.requestAccess) {
      const setting = await query<{ value: boolean }>(
        `SELECT value FROM app_settings WHERE key = 'allow_registration_requests'`
      ).catch(() => ({ rows: [] as Array<{ value: boolean }> }));
      if (setting.rows.length > 0 && setting.rows[0].value === false) {
        throw new HttpError(
          403,
          'New registration requests are currently turned OFF by the admin. Use an invite code instead.',
          'REQUESTS_CLOSED'
        );
      }
    }

    const result = await withTransaction(async (client) => {
      let invitedByUserId: string | null = null;
      let accountStatus: 'active' | 'pending' = 'pending';
      let invitationId: string | null = null;

      if (hasInviteCode) {
        const code = data.inviteCode!.trim().toUpperCase();
        const inviteRes = await client.query<{
          id: string;
          email: string | null;
          created_by_user_id: string;
          max_uses: number;
          uses_count: number;
          status: string;
          expires_at: Date;
        }>(
          `SELECT id, email, created_by_user_id, max_uses, uses_count, status, expires_at
           FROM invitations
           WHERE UPPER(code) = $1
           FOR UPDATE`,
          [code]
        );

        if (inviteRes.rows.length === 0) {
          throw new HttpError(400, 'Invalid invitation code.', 'INVALID_INVITE');
        }

        const inv = inviteRes.rows[0];
        if (inv.status !== 'active') {
          throw new HttpError(400, 'This invitation code is no longer active.', 'INVITE_INACTIVE');
        }
        if (new Date(inv.expires_at).getTime() < Date.now()) {
          await client.query(`UPDATE invitations SET status = 'expired' WHERE id = $1`, [inv.id]);
          throw new HttpError(400, 'This invitation code has expired.', 'INVITE_EXPIRED');
        }
        if (inv.uses_count >= inv.max_uses) {
          await client.query(`UPDATE invitations SET status = 'used' WHERE id = $1`, [inv.id]);
          throw new HttpError(400, 'This invitation code has already been used.', 'INVITE_USED');
        }
        if (inv.email && inv.email.toLowerCase() !== email) {
          throw new HttpError(403, 'This invitation code is restricted to a different email address.', 'INVITE_EMAIL_MISMATCH');
        }

        invitedByUserId = inv.created_by_user_id;
        accountStatus = 'active';
        invitationId = inv.id;
      }

      const userRes = await client.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, role, account_status, email_verified, invited_by_user_id)
         VALUES ($1, $2, 'user', $3, FALSE, $4)
         RETURNING id`,
        [email, passwordHash, accountStatus, invitedByUserId]
      );
      const userId = userRes.rows[0].id;

      await client.query(
        `INSERT INTO user_profiles (user_id, unique_handle, display_name)
         VALUES ($1, $2, $3)`,
        [userId, handle, data.displayName]
      );

      await client.query(
        `INSERT INTO user_presence (user_id, is_online, last_seen_at)
         VALUES ($1, FALSE, NOW())`,
        [userId]
      );

      if (invitationId) {
        await client.query(
          `UPDATE invitations
           SET uses_count = uses_count + 1,
               used_by_user_id = $2,
               used_at = NOW(),
               status = CASE WHEN uses_count + 1 >= max_uses THEN 'used' ELSE 'active' END
           WHERE id = $1`,
          [invitationId, userId]
        );

        // Automatically add inviter and new user as mutual contacts
        if (invitedByUserId) {
          await client.query(
            `INSERT INTO contacts (owner_id, contact_user_id)
             VALUES ($1, $2), ($2, $1)
             ON CONFLICT DO NOTHING`,
            [userId, invitedByUserId]
          );
        }
      }

      return { userId, accountStatus };
    });

    const code = await issueEmailToken(result.userId, 'verify_email', 30);
    const mail = await sendVerificationEmail(email, data.displayName, code);

    res.status(201).json({
      message:
        result.accountStatus === 'active'
          ? 'Account created! Please verify your email address.'
          : 'Registration request submitted. Please verify your email while awaiting admin approval.',
      accountStatus: result.accountStatus,
      emailVerificationRequired: true,
      emailDeliveryMode: mail.mode,
      ...(env.NODE_ENV !== 'production' && mail.mode === 'console' ? { devVerificationCode: code } : {}),
      userId: result.userId,
    });
  })
);

// POST /api/auth/verify-email
router.post(
  '/verify-email',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const data = verifyEmailSchema.parse(req.body);
    const userRes = await query<{ id: string; email_verified: boolean }>(
      'SELECT id, email_verified FROM users WHERE LOWER(email) = LOWER($1)',
      [data.email]
    );
    if (userRes.rows.length === 0) {
      throw new HttpError(404, 'Account not found.', 'NOT_FOUND');
    }
    const user = userRes.rows[0];
    if (user.email_verified) {
      res.json({ message: 'Email is already verified.', verified: true });
      return;
    }

    const tokenHash = sha256(`${user.id}:verify_email:${data.code}`);
    const tokRes = await query<{ id: string; expires_at: Date }>(
      `SELECT id, expires_at FROM email_tokens
       WHERE user_id = $1 AND purpose = 'verify_email' AND token_hash = $2 AND consumed_at IS NULL
       ORDER BY created_at DESC LIMIT 1`,
      [user.id, tokenHash]
    );

    if (tokRes.rows.length === 0) {
      throw new HttpError(400, 'Invalid verification code.', 'INVALID_CODE');
    }
    if (new Date(tokRes.rows[0].expires_at).getTime() < Date.now()) {
      throw new HttpError(400, 'Verification code has expired. Please request a new one.', 'CODE_EXPIRED');
    }

    await withTransaction(async (client) => {
      await client.query(`UPDATE email_tokens SET consumed_at = NOW() WHERE id = $1`, [tokRes.rows[0].id]);
      await client.query(
        `UPDATE users SET email_verified = TRUE, email_verified_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [user.id]
      );
    });

    res.json({ message: 'Email verified successfully. You can now sign in.', verified: true });
  })
);

// POST /api/auth/resend-verification
router.post(
  '/resend-verification',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const { email } = forgotPasswordSchema.parse(req.body);
    const userRes = await query<{ id: string; email_verified: boolean; display_name: string }>(
      `SELECT u.id, u.email_verified, COALESCE(p.display_name, u.email) AS display_name
       FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE LOWER(u.email) = LOWER($1)`,
      [email]
    );

    if (userRes.rows.length === 0) {
      res.json({ message: 'If the account exists, a verification code has been sent.' });
      return;
    }

    const user = userRes.rows[0];
    if (user.email_verified) {
      res.json({ message: 'Email is already verified.' });
      return;
    }

    const code = await issueEmailToken(user.id, 'verify_email', 30);
    const mail = await sendVerificationEmail(email, user.display_name, code);

    res.json({
      message: 'Verification code sent.',
      emailDeliveryMode: mail.mode,
      ...(env.NODE_ENV !== 'production' && mail.mode === 'console' ? { devVerificationCode: code } : {}),
    });
  })
);

// POST /api/auth/login
router.post(
  '/login',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const data = loginSchema.parse(req.body);
    const userRes = await query<{
      id: string;
      email: string;
      password_hash: string;
      role: 'owner' | 'admin' | 'user';
      account_status: string;
      email_verified: boolean;
    }>(
      `SELECT id, email, password_hash, role, account_status, email_verified
       FROM users WHERE LOWER(email) = LOWER($1)`,
      [data.email]
    );

    if (userRes.rows.length === 0) {
      throw new HttpError(401, 'Invalid email or password.', 'INVALID_CREDENTIALS');
    }

    const user = userRes.rows[0];
    const ok = await verifyPassword(data.password, user.password_hash);
    if (!ok) {
      throw new HttpError(401, 'Invalid email or password.', 'INVALID_CREDENTIALS');
    }

    if (user.account_status === 'deactivated' || user.account_status === 'deleted') {
      throw new HttpError(403, 'This account has been deactivated.', 'ACCOUNT_DEACTIVATED');
    }
    if (user.account_status === 'rejected') {
      throw new HttpError(403, 'Your registration request was not approved.', 'ACCOUNT_REJECTED');
    }
    if (!user.email_verified) {
      res.status(403).json({
        error: 'Please verify your email address before signing in.',
        code: 'EMAIL_NOT_VERIFIED',
        email: user.email,
      });
      return;
    }

    const session = await createSessionForUser({
      userId: user.id,
      role: user.role,
      deviceName: data.deviceName,
      platform: data.platform,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    const profile = await serializeUser(user.id);

    res.json({
      accessToken: session.accessToken,
      sessionId: session.sessionId,
      expiresAt: session.expiresAt,
      user: profile,
    });
  })
);

// POST /api/auth/google (real Google ID token sign-in / invite-only sign-up)
router.post(
  '/google',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    const inviteCode = typeof req.body?.inviteCode === 'string' ? req.body.inviteCode.trim().toUpperCase() : '';
    const requestAccess = Boolean(req.body?.requestAccess);

    if (!idToken) {
      throw new HttpError(400, 'Google ID token is required.', 'MISSING_ID_TOKEN');
    }

    const googleResp = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
    );
    if (!googleResp.ok) {
      throw new HttpError(401, 'Invalid Google token.', 'INVALID_GOOGLE_TOKEN');
    }
    const tokenInfo = (await googleResp.json()) as {
      email?: string;
      email_verified?: string | boolean;
      name?: string;
      aud?: string;
    };

    const allowedClientId = process.env.GOOGLE_CLIENT_ID;
    if (allowedClientId && tokenInfo.aud !== allowedClientId) {
      throw new HttpError(401, 'Google token audience mismatch.', 'INVALID_GOOGLE_AUDIENCE');
    }

    const email = tokenInfo.email?.toLowerCase();
    const isVerified = tokenInfo.email_verified === true || tokenInfo.email_verified === 'true';
    if (!email || !isVerified) {
      throw new HttpError(400, 'Verified Google email is required.', 'EMAIL_NOT_VERIFIED');
    }

    const existing = await query<{
      id: string;
      role: 'owner' | 'admin' | 'user';
      account_status: string;
    }>('SELECT id, role, account_status FROM users WHERE LOWER(email) = $1', [email]);

    let userId: string;
    let role: 'owner' | 'admin' | 'user' = 'user';

    if (existing.rows.length > 0) {
      const u = existing.rows[0];
      if (u.account_status === 'deactivated' || u.account_status === 'deleted' || u.account_status === 'rejected') {
        throw new HttpError(403, 'This account is not active.', 'ACCOUNT_INACTIVE');
      }
      if (u.account_status === 'pending') {
        res.status(403).json({
          error: 'Your account is waiting for admin approval.',
          code: 'PENDING_APPROVAL',
        });
        return;
      }
      userId = u.id;
      role = u.role;
    } else {
      if (!inviteCode && !requestAccess) {
        throw new HttpError(
          403,
          'MitraChat is private. Provide an invite code or request admin approval.',
          'INVITE_REQUIRED'
        );
      }
      if (!inviteCode) {
        const setting = await query<{ value: boolean }>(
          `SELECT value FROM app_settings WHERE key = 'allow_google_signup'`
        ).catch(() => ({ rows: [] as Array<{ value: boolean }> }));
        if (setting.rows.length > 0 && setting.rows[0].value === false) {
          throw new HttpError(
            403,
            'New Google sign-ups are currently turned OFF by the admin.',
            'GOOGLE_SIGNUP_CLOSED'
          );
        }
      }
      const displayName = tokenInfo.name?.trim() || email.split('@')[0];
      const randomPassHash = await hashPassword(generateSessionToken());
      const handle = generateHandle(displayName);

      const created = await withTransaction(async (client) => {
        let invitedBy: string | null = null;
        let status: 'active' | 'pending' = 'pending';
        let invId: string | null = null;

        if (inviteCode) {
          const invRes = await client.query<{
            id: string;
            email: string | null;
            created_by_user_id: string;
            max_uses: number;
            uses_count: number;
            status: string;
            expires_at: Date;
          }>(
            `SELECT id, email, created_by_user_id, max_uses, uses_count, status, expires_at
             FROM invitations WHERE UPPER(code) = $1 FOR UPDATE`,
            [inviteCode]
          );
          if (invRes.rows.length === 0) throw new HttpError(400, 'Invalid invitation code.', 'INVALID_INVITE');
          const inv = invRes.rows[0];
          if (inv.status !== 'active' || inv.uses_count >= inv.max_uses || new Date(inv.expires_at).getTime() < Date.now()) {
            throw new HttpError(400, 'Invitation code is no longer valid.', 'INVITE_INACTIVE');
          }
          if (inv.email && inv.email.toLowerCase() !== email) {
            throw new HttpError(403, 'Invitation code is locked to another email.', 'INVITE_EMAIL_MISMATCH');
          }
          invitedBy = inv.created_by_user_id;
          invId = inv.id;
          status = 'active';
        }

        const uRes = await client.query<{ id: string }>(
          `INSERT INTO users (email, password_hash, role, account_status, email_verified, email_verified_at, invited_by_user_id)
           VALUES ($1, $2, 'user', $3, TRUE, NOW(), $4) RETURNING id`,
          [email, randomPassHash, status, invitedBy]
        );
        const uid = uRes.rows[0].id;
        await client.query(
          `INSERT INTO user_profiles (user_id, unique_handle, display_name) VALUES ($1, $2, $3)`,
          [uid, handle, displayName]
        );
        await client.query(
          `INSERT INTO user_presence (user_id, is_online, last_seen_at) VALUES ($1, FALSE, NOW())`,
          [uid]
        );
        if (invId) {
          await client.query(
            `UPDATE invitations SET uses_count = uses_count + 1, used_by_user_id = $2, used_at = NOW(),
             status = CASE WHEN uses_count + 1 >= max_uses THEN 'used' ELSE 'active' END WHERE id = $1`,
            [invId, uid]
          );
        }
        return { uid, status };
      });

      if (created.status === 'pending') {
        res.status(201).json({
          message: 'Google sign-up request submitted. Waiting for admin approval.',
          accountStatus: 'pending',
        });
        return;
      }
      userId = created.uid;
    }

    const session = await createSessionForUser({
      userId,
      role,
      deviceName: typeof req.body?.deviceName === 'string' ? req.body.deviceName : 'MitraChat Google',
      platform: req.body?.platform === 'web' || req.body?.platform === 'ios' ? req.body.platform : 'android',
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
    const profile = await serializeUser(userId);

    res.json({
      accessToken: session.accessToken,
      sessionId: session.sessionId,
      expiresAt: session.expiresAt,
      user: profile,
    });
  })
);

// POST /api/auth/logout
router.post(
  '/logout',
  authenticate,
  asyncHandler(async (req, res) => {
    await query('UPDATE device_sessions SET revoked_at = NOW() WHERE id = $1', [req.user!.sessionId]);
    res.json({ message: 'Logged out successfully.' });
  })
);

// POST /api/auth/forgot-password
router.post(
  '/forgot-password',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const { email } = forgotPasswordSchema.parse(req.body);
    const userRes = await query<{ id: string; display_name: string }>(
      `SELECT u.id, COALESCE(p.display_name, u.email) AS display_name
       FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE LOWER(u.email) = LOWER($1) AND u.account_status <> 'deleted'`,
      [email]
    );

    if (userRes.rows.length === 0) {
      res.json({ message: 'If an account with that email exists, a reset code has been sent.' });
      return;
    }

    const user = userRes.rows[0];
    const code = await issueEmailToken(user.id, 'reset_password', 20);
    const mail = await sendPasswordResetEmail(email, user.display_name, code);

    res.json({
      message: 'If an account with that email exists, a reset code has been sent.',
      emailDeliveryMode: mail.mode,
      ...(env.NODE_ENV !== 'production' && mail.mode === 'console' ? { devResetCode: code } : {}),
    });
  })
);

// POST /api/auth/reset-password
router.post(
  '/reset-password',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const data = resetPasswordSchema.parse(req.body);
    const userRes = await query<{ id: string }>(
      `SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND account_status <> 'deleted'`,
      [data.email]
    );
    if (userRes.rows.length === 0) {
      throw new HttpError(400, 'Invalid reset code or email.', 'INVALID_CODE');
    }
    const userId = userRes.rows[0].id;
    const tokenHash = sha256(`${userId}:reset_password:${data.code}`);

    const tokRes = await query<{ id: string; expires_at: Date }>(
      `SELECT id, expires_at FROM email_tokens
       WHERE user_id = $1 AND purpose = 'reset_password' AND token_hash = $2 AND consumed_at IS NULL
       ORDER BY created_at DESC LIMIT 1`,
      [userId, tokenHash]
    );

    if (tokRes.rows.length === 0 || new Date(tokRes.rows[0].expires_at).getTime() < Date.now()) {
      throw new HttpError(400, 'Invalid or expired reset code.', 'INVALID_CODE');
    }

    const newHash = await hashPassword(data.newPassword);
    await withTransaction(async (client) => {
      await client.query(`UPDATE email_tokens SET consumed_at = NOW() WHERE id = $1`, [tokRes.rows[0].id]);
      await client.query(`UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2`, [newHash, userId]);
      // Revoke all existing sessions for security
      await client.query(`UPDATE device_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`, [
        userId,
      ]);
    });

    res.json({ message: 'Password reset successfully. Please sign in with your new password.' });
  })
);

// GET /api/auth/me
router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const profile = await serializeUser(req.user!.id);
    res.json({ user: profile });
  })
);

// GET /api/auth/sessions
router.get(
  '/sessions',
  authenticate,
  asyncHandler(async (req, res) => {
    const sessions = await query(
      `SELECT id, device_name, platform, created_at, last_active_at, expires_at,
              (id = $2) AS is_current
       FROM device_sessions
       WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()
       ORDER BY last_active_at DESC`,
      [req.user!.id, req.user!.sessionId]
    );
    res.json({ sessions: sessions.rows });
  })
);

// DELETE /api/auth/sessions/:sessionId
router.delete(
  '/sessions/:sessionId',
  authenticate,
  asyncHandler(async (req, res) => {
    await query(
      `UPDATE device_sessions SET revoked_at = NOW() WHERE id = $1 AND user_id = $2`,
      [req.params.sessionId, req.user!.id]
    );
    res.json({ message: 'Session revoked.' });
  })
);

export default router;
