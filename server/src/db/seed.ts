import { env } from '../config/env';
import { pool, withTransaction } from './pool';
import { hashPassword, generateHandle } from '../lib/auth';

async function seedOwner() {
  const email = env.ADMIN_EMAIL;
  const password = env.ADMIN_PASSWORD;
  const displayName = env.ADMIN_DISPLAY_NAME;

  if (!email || !password) {
    console.log('[seed] ADMIN_EMAIL or ADMIN_PASSWORD not set. Skipping owner bootstrap.');
    return;
  }

  const existing = await pool.query('SELECT id, role FROM users WHERE LOWER(email) = LOWER($1)', [email]);
  if (existing.rows.length > 0) {
    console.log(`[seed] Owner user already exists (${email}, role=${existing.rows[0].role}).`);
    return;
  }

  const passwordHash = await hashPassword(password);
  const handle = generateHandle(displayName, 'owner');

  await withTransaction(async (client) => {
    const userRes = await client.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role, account_status, email_verified, email_verified_at)
       VALUES ($1, $2, 'owner', 'active', TRUE, NOW())
       RETURNING id`,
      [email.toLowerCase(), passwordHash]
    );
    const userId = userRes.rows[0].id;

    await client.query(
      `INSERT INTO user_profiles (user_id, unique_handle, display_name, bio)
       VALUES ($1, $2, $3, 'MitraChat Owner & Administrator')`,
      [userId, handle, displayName]
    );

    await client.query(
      `INSERT INTO user_presence (user_id, is_online, last_seen_at)
       VALUES ($1, FALSE, NOW())`,
      [userId]
    );

    console.log(`[seed] Created owner account: ${email} (id=${userId}, handle=@${handle})`);
  });
}

seedOwner()
  .catch((err) => {
    console.error('[seed] Failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
