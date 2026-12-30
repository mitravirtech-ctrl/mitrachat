import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool';
import { authenticate, requireActive } from '../middleware/auth';
import { asyncHandler } from '../middleware/error';

const router = Router();
router.use(authenticate, requireActive);

// POST /api/notifications/token
router.post(
  '/token',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      expoPushToken: z.string().trim().min(10).max(512),
      platform: z.enum(['android', 'ios', 'web']).default('android'),
      deviceName: z.string().trim().max(120).optional(),
    });
    const data = schema.parse(req.body);

    await query(
      `INSERT INTO push_tokens (user_id, expo_push_token, platform, device_name, active, last_used_at, updated_at)
       VALUES ($1, $2, $3, $4, TRUE, NOW(), NOW())
       ON CONFLICT (expo_push_token)
       DO UPDATE SET user_id = EXCLUDED.user_id,
                     platform = EXCLUDED.platform,
                     device_name = EXCLUDED.device_name,
                     active = TRUE,
                     last_used_at = NOW(),
                     updated_at = NOW()`,
      [req.user!.id, data.expoPushToken, data.platform, data.deviceName ?? null]
    );

    res.json({ registered: true });
  })
);

// DELETE /api/notifications/token
router.delete(
  '/token',
  asyncHandler(async (req, res) => {
    const schema = z.object({ expoPushToken: z.string().trim().min(1) });
    const { expoPushToken } = schema.parse(req.body);
    await query(`UPDATE push_tokens SET active = FALSE WHERE expo_push_token = $1 AND user_id = $2`, [
      expoPushToken,
      req.user!.id,
    ]);
    res.json({ unregistered: true });
  })
);

export default router;
