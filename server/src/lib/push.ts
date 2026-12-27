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
    const tokens = res.rows.map((r) => r.expo_push_token).filter((t) => t.startsWith('ExponentPushToken[') || t.startsWith('ExpoPushToken['));
    if (tokens.length === 0) return;

    const messages: ExpoPushMessage[] = tokens.map((to) => ({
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
    });
  } catch (err) {
    console.warn('[push] Failed to send Expo push notification:', (err as Error).message);
  }
}
