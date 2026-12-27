import { Router } from 'express';
import { query, withTransaction } from '../db/pool';
import { authenticate, requireActive, requireAdmin } from '../middleware/auth';
import { asyncHandler, HttpError } from '../middleware/error';

const router = Router();

router.use(authenticate, requireActive, requireAdmin);

// GET /api/admin/settings
router.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    const rows = await query<{ key: string; value: boolean }>(`SELECT key, value FROM app_settings`);
    const map: Record<string, boolean> = {};
    for (const r of rows.rows) map[r.key] = Boolean(r.value);
    res.json({
      allowRegistrationRequests: map.allow_registration_requests ?? true,
      allowGoogleSignup: map.allow_google_signup ?? true,
    });
  })
);

// PATCH /api/admin/settings
router.patch(
  '/settings',
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    if (typeof body.allowRegistrationRequests === 'boolean') {
      await query(
        `INSERT INTO app_settings (key, value, updated_by, updated_at)
         VALUES ('allow_registration_requests', $1::jsonb, $2, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        [JSON.stringify(body.allowRegistrationRequests), req.user!.id]
      );
    }
    if (typeof body.allowGoogleSignup === 'boolean') {
      await query(
        `INSERT INTO app_settings (key, value, updated_by, updated_at)
         VALUES ('allow_google_signup', $1::jsonb, $2, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        [JSON.stringify(body.allowGoogleSignup), req.user!.id]
      );
    }

    const rows = await query<{ key: string; value: boolean }>(`SELECT key, value FROM app_settings`);
    const map: Record<string, boolean> = {};
    for (const r of rows.rows) map[r.key] = Boolean(r.value);
    res.json({
      allowRegistrationRequests: map.allow_registration_requests ?? true,
      allowGoogleSignup: map.allow_google_signup ?? true,
    });
  })
);

// GET /api/admin/overview
router.get(
  '/overview',
  asyncHandler(async (_req, res) => {
    const stats = await query<{
      total_users: string;
      active_users: string;
      pending_users: string;
      deactivated_users: string;
      total_messages: string;
      total_conversations: string;
      active_invitations: string;
      open_reports: string;
    }>(`
      SELECT
        (SELECT COUNT(*) FROM users WHERE account_status <> 'deleted') AS total_users,
        (SELECT COUNT(*) FROM users WHERE account_status = 'active') AS active_users,
        (SELECT COUNT(*) FROM users WHERE account_status = 'pending') AS pending_users,
        (SELECT COUNT(*) FROM users WHERE account_status = 'deactivated') AS deactivated_users,
        (SELECT COUNT(*) FROM messages WHERE deleted_at IS NULL) AS total_messages,
        (SELECT COUNT(*) FROM conversations) AS total_conversations,
        (SELECT COUNT(*) FROM invitations WHERE status = 'active' AND expires_at > NOW()) AS active_invitations,
        (SELECT COUNT(*) FROM user_reports WHERE status = 'open') AS open_reports
    `);
    res.json({ stats: stats.rows[0] });
  })
);

// GET /api/admin/users
router.get(
  '/users',
  asyncHandler(async (req, res) => {
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : null;
    const params: unknown[] = [];
    let where = `WHERE u.account_status <> 'deleted'`;
    if (statusFilter && ['pending', 'active', 'rejected', 'deactivated'].includes(statusFilter)) {
      params.push(statusFilter);
      where += ` AND u.account_status = $${params.length}`;
    }

    const result = await query(
      `SELECT u.id, u.email, u.role, u.account_status, u.email_verified, u.created_at,
              p.unique_handle, p.display_name, p.bio,
              pr.is_online, pr.last_seen_at
       FROM users u
       LEFT JOIN user_profiles p ON p.user_id = u.id
       LEFT JOIN user_presence pr ON pr.user_id = u.id
       ${where}
       ORDER BY
         CASE WHEN u.account_status = 'pending' THEN 0 ELSE 1 END,
         u.created_at DESC
       LIMIT 200`,
      params
    );

    res.json({ users: result.rows });
  })
);

// POST /api/admin/users/:userId/approve
router.post(
  '/users/:userId/approve',
  asyncHandler(async (req, res) => {
    const result = await query(
      `UPDATE users SET account_status = 'active', updated_at = NOW()
       WHERE id = $1 AND account_status IN ('pending', 'rejected', 'deactivated')
       RETURNING id, email, account_status`,
      [req.params.userId]
    );
    if (result.rows.length === 0) {
      throw new HttpError(404, 'User not found or already active.', 'NOT_FOUND');
    }
    res.json({ user: result.rows[0], message: 'User approved.' });
  })
);

// POST /api/admin/users/:userId/reject
router.post(
  '/users/:userId/reject',
  asyncHandler(async (req, res) => {
    if (req.params.userId === req.user!.id) {
      throw new HttpError(400, 'You cannot reject your own account.', 'INVALID_ACTION');
    }
    const result = await withTransaction(async (client) => {
      const u = await client.query(
        `UPDATE users SET account_status = 'rejected', updated_at = NOW()
         WHERE id = $1 AND role <> 'owner'
         RETURNING id, email, account_status`,
        [req.params.userId]
      );
      if (u.rows.length === 0) {
        throw new HttpError(404, 'User not found or cannot be rejected.', 'NOT_FOUND');
      }
      await client.query(`UPDATE device_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`, [
        req.params.userId,
      ]);
      return u.rows[0];
    });
    res.json({ user: result, message: 'User registration rejected.' });
  })
);

// POST /api/admin/users/:userId/deactivate
router.post(
  '/users/:userId/deactivate',
  asyncHandler(async (req, res) => {
    if (req.params.userId === req.user!.id) {
      throw new HttpError(400, 'You cannot deactivate your own account.', 'INVALID_ACTION');
    }
    const result = await withTransaction(async (client) => {
      const u = await client.query(
        `UPDATE users SET account_status = 'deactivated', updated_at = NOW()
         WHERE id = $1 AND role <> 'owner'
         RETURNING id, email, account_status`,
        [req.params.userId]
      );
      if (u.rows.length === 0) {
        throw new HttpError(404, 'User not found or cannot be deactivated.', 'NOT_FOUND');
      }
      await client.query(`UPDATE device_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`, [
        req.params.userId,
      ]);
      await client.query(`UPDATE push_tokens SET active = FALSE WHERE user_id = $1`, [req.params.userId]);
      return u.rows[0];
    });
    res.json({ user: result, message: 'User deactivated.' });
  })
);

// DELETE /api/admin/users/:userId (remove user account)
router.delete(
  '/users/:userId',
  asyncHandler(async (req, res) => {
    if (req.params.userId === req.user!.id) {
      throw new HttpError(400, 'You cannot remove your own account here.', 'INVALID_ACTION');
    }
    const check = await query<{ role: string }>('SELECT role FROM users WHERE id = $1', [req.params.userId]);
    if (check.rows.length === 0) {
      throw new HttpError(404, 'User not found.', 'NOT_FOUND');
    }
    if (check.rows[0].role === 'owner') {
      throw new HttpError(403, 'Owner account cannot be deleted.', 'FORBIDDEN');
    }

    await query('DELETE FROM users WHERE id = $1', [req.params.userId]);
    res.json({ message: 'User removed permanently.' });
  })
);

// GET /api/admin/reports
router.get(
  '/reports',
  asyncHandler(async (_req, res) => {
    const reports = await query(
      `SELECT r.id, r.reason, r.details, r.status, r.created_at,
              rep.display_name AS reporter_name,
              tgt.display_name AS reported_user_name
       FROM user_reports r
       LEFT JOIN user_profiles rep ON rep.user_id = r.reporter_id
       LEFT JOIN user_profiles tgt ON tgt.user_id = r.reported_user_id
       ORDER BY r.created_at DESC
       LIMIT 100`
    );
    res.json({ reports: reports.rows });
  })
);

export default router;
