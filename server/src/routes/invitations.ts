import { Router } from 'express';
import { query } from '../db/pool';
import { generateInviteCode } from '../lib/auth';
import { sendInvitationEmail } from '../lib/email';
import { createInviteSchema } from '../lib/validation';
import { authenticate, requireActive } from '../middleware/auth';
import { asyncHandler, HttpError } from '../middleware/error';

const router = Router();

// Public validate code endpoint (returns minimal info, no user directory leak)
router.get(
  '/validate/:code',
  asyncHandler(async (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const inv = await query<{
      status: string;
      uses_count: number;
      max_uses: number;
      expires_at: Date;
      email: string | null;
    }>(
      `SELECT status, uses_count, max_uses, expires_at, email
       FROM invitations WHERE UPPER(code) = $1`,
      [code]
    );
    if (inv.rows.length === 0) {
      res.json({ valid: false, reason: 'Invitation code not found.' });
      return;
    }
    const row = inv.rows[0];
    const expired = new Date(row.expires_at).getTime() < Date.now();
    const valid = row.status === 'active' && !expired && row.uses_count < row.max_uses;
    res.json({
      valid,
      emailRestricted: Boolean(row.email),
      reason: valid ? null : expired ? 'Invitation expired.' : 'Invitation no longer valid.',
    });
  })
);

// GET /api/invitations (user's own invites, or all for admin/owner)
router.get(
  '/',
  authenticate,
  requireActive,
  asyncHandler(async (req, res) => {
    const isAdmin = req.user!.role === 'owner' || req.user!.role === 'admin';
    const result = isAdmin
      ? await query(
          `SELECT i.id, i.code, i.email, i.max_uses, i.uses_count, i.status, i.note,
                  i.expires_at, i.used_at, i.created_at,
                  creator.display_name AS created_by_name,
                  used.display_name AS used_by_name
           FROM invitations i
           LEFT JOIN user_profiles creator ON creator.user_id = i.created_by_user_id
           LEFT JOIN user_profiles used ON used.user_id = i.used_by_user_id
           ORDER BY i.created_at DESC
           LIMIT 100`
        )
      : await query(
          `SELECT i.id, i.code, i.email, i.max_uses, i.uses_count, i.status, i.note,
                  i.expires_at, i.used_at, i.created_at,
                  creator.display_name AS created_by_name,
                  used.display_name AS used_by_name
           FROM invitations i
           LEFT JOIN user_profiles creator ON creator.user_id = i.created_by_user_id
           LEFT JOIN user_profiles used ON used.user_id = i.used_by_user_id
           WHERE i.created_by_user_id = $1
           ORDER BY i.created_at DESC
           LIMIT 100`,
          [req.user!.id]
        );
    res.json({ invitations: result.rows });
  })
);

// POST /api/invitations
router.post(
  '/',
  authenticate,
  requireActive,
  asyncHandler(async (req, res) => {
    const data = createInviteSchema.parse(req.body);
    const code = generateInviteCode();
    const expiresAt = new Date(Date.now() + data.expiresInDays * 24 * 60 * 60 * 1000);

    const insertRes = await query(
      `INSERT INTO invitations (code, email, created_by_user_id, max_uses, note, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, code, email, max_uses, uses_count, status, note, expires_at, created_at`,
      [code, data.email ? data.email.toLowerCase() : null, req.user!.id, data.maxUses, data.note ?? null, expiresAt]
    );

    let emailDeliveryMode: 'smtp' | 'console' | null = null;
    if (data.email) {
      const mail = await sendInvitationEmail(data.email, req.user!.displayName, code, data.note);
      emailDeliveryMode = mail.mode;
    }

    res.status(201).json({
      invitation: insertRes.rows[0],
      emailDeliveryMode,
    });
  })
);

// DELETE /api/invitations/:id (revoke)
router.delete(
  '/:id',
  authenticate,
  requireActive,
  asyncHandler(async (req, res) => {
    const isAdmin = req.user!.role === 'owner' || req.user!.role === 'admin';
    const result = isAdmin
      ? await query(
          `UPDATE invitations SET status = 'revoked' WHERE id = $1 AND status = 'active' RETURNING id`,
          [req.params.id]
        )
      : await query(
          `UPDATE invitations SET status = 'revoked'
           WHERE id = $1 AND created_by_user_id = $2 AND status = 'active' RETURNING id`,
          [req.params.id, req.user!.id]
        );

    if (result.rows.length === 0) {
      throw new HttpError(404, 'Active invitation not found.', 'NOT_FOUND');
    }

    res.json({ message: 'Invitation revoked.' });
  })
);

export default router;
