import crypto from 'crypto';
import { query } from '../db/pool';
import { env } from '../config/env';

interface ExpoPushMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  sound?: 'default';
  priority?: 'default' | 'normal' | 'high';
  channelId?: string;
}

interface FirebaseServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

let cachedFcmToken: { token: string; expiresAt: number } | null = null;

function getFirebaseServiceAccount(): FirebaseServiceAccount | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as FirebaseServiceAccount;
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) return null;
    return parsed;
  } catch {
    console.warn('[push] Invalid FIREBASE_SERVICE_ACCOUNT_JSON env var');
    return null;
  }
}

function base64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getFcmAccessToken(sa: FirebaseServiceAccount): Promise<string | null> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedFcmToken && cachedFcmToken.expiresAt > now + 60) {
    return cachedFcmToken.token;
  }
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64Url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: tokenUri,
      iat: now,
      exp: now + 3600,
    })
  );
  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  const signature = base64Url(signer.sign(sa.private_key.replace(/\\n/g, '\n')));
  const assertion = `${signingInput}.${signature}`;

  const res = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${encodeURIComponent(assertion)}`,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.warn('[push] FCM OAuth failed:', res.status, errText.slice(0, 200));
    return null;
  }
  const json = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) return null;
  cachedFcmToken = {
    token: json.access_token,
    expiresAt: now + (json.expires_in ?? 3500),
  };
  return json.access_token;
}

async function sendViaFcmV1(
  tokens: string[],
  params: { title: string; body: string; data?: Record<string, unknown>; channelId?: string }
): Promise<void> {
  const sa = getFirebaseServiceAccount();
  if (!sa) return;
  const accessToken = await getFcmAccessToken(sa);
  if (!accessToken) return;

  const stringData: Record<string, string> = {};
  if (params.data) {
    for (const [k, v] of Object.entries(params.data)) {
      stringData[k] = typeof v === 'string' ? v : JSON.stringify(v);
    }
  }

  const endpoint = `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`;
  await Promise.allSettled(
    tokens.map(async (token) => {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token,
            notification: {
              title: params.title,
              body: params.body,
            },
            data: stringData,
            android: {
              priority: 'HIGH',
              notification: {
                channel_id: params.channelId ?? 'messages',
                sound: 'default',
                default_vibrate_timings: true,
              },
            },
          },
        }),
      });
      if (res.status === 404 || res.status === 400) {
        // Deactivate invalid/unregistered FCM token
        const text = await res.text().catch(() => '');
        if (text.includes('UNREGISTERED') || text.includes('INVALID_ARGUMENT')) {
          await query(`UPDATE push_tokens SET active = FALSE WHERE expo_push_token = $1`, [token]).catch(() => {});
        }
      }
    })
  );
}

export async function sendPushToUsers(params: {
  userIds: string[];
  title: string;
  body: string;
  data?: Record<string, unknown>;
  channelId?: string;
}): Promise<void> {
  if (params.userIds.length === 0) return;

  try {
    const res = await query<{ expo_push_token: string }>(
      `SELECT expo_push_token FROM push_tokens
       WHERE user_id = ANY($1::uuid[]) AND active = TRUE`,
      [params.userIds]
    );
    const allTokens = res.rows.map((r) => r.expo_push_token).filter(Boolean);
    if (allTokens.length === 0) return;

    const expoTokens = allTokens.filter(
      (t) => t.startsWith('ExponentPushToken[') || t.startsWith('ExpoPushToken[')
    );
    const fcmTokens = allTokens.filter(
      (t) => !t.startsWith('ExponentPushToken[') && !t.startsWith('ExpoPushToken[')
    );

    if (expoTokens.length > 0) {
      const messages: ExpoPushMessage[] = expoTokens.map((to) => ({
        to,
        title: params.title,
        body: params.body,
        data: params.data,
        sound: 'default',
        priority: 'high',
        channelId: params.channelId ?? 'messages',
      }));
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (env.EXPO_ACCESS_TOKEN) {
        headers.Authorization = `Bearer ${env.EXPO_ACCESS_TOKEN}`;
      }
      await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers,
        body: JSON.stringify(messages),
      }).catch(() => {});
    }

    if (fcmTokens.length > 0) {
      await sendViaFcmV1(fcmTokens, params);
    }
  } catch (err) {
    console.warn('[push] Failed to send push notification:', (err as Error).message);
  }
}
