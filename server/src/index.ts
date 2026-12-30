import http from 'http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env, isLiveKitConfigured, isSmtpConfigured, isStorageConfigured } from './config/env';
import { checkDbHealth, query } from './db/pool';
import { apiRateLimiter } from './middleware/rateLimit';
import { errorHandler } from './middleware/error';
import { attachWebSocketServer } from './ws/server';

import authRoutes from './routes/auth';
import invitationRoutes from './routes/invitations';
import adminRoutes from './routes/admin';
import userRoutes from './routes/users';
import conversationRoutes from './routes/conversations';
import messageRoutes from './routes/messages';
import mediaRoutes from './routes/media';
import callRoutes from './routes/calls';
import notificationRoutes from './routes/notifications';
import statusRoutes from './routes/statuses';

const app = express();

app.set('trust proxy', 1);
app.use(helmet());
app.use(
  cors({
    origin: env.CORS_ORIGIN === '*' ? true : env.CORS_ORIGIN.split(',').map((s) => s.trim()),
    credentials: true,
  })
);
app.use(express.json({ limit: '15mb' }));
app.use(apiRateLimiter);

app.get('/health', async (_req, res) => {
  const dbOk = await checkDbHealth();
  res.status(dbOk ? 200 : 503).json({
    service: 'mitrachat-server',
    status: dbOk ? 'ok' : 'degraded',
    database: dbOk ? 'connected' : 'disconnected',
    storage: isStorageConfigured ? 'configured' : 'not_configured',
    livekit: isLiveKitConfigured ? 'configured' : 'not_configured',
    email: isSmtpConfigured ? 'smtp' : 'console_dev_mode',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/invitations', invitationRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/users', userRoutes);
app.use('/api/conversations', conversationRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/calls', callRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/statuses', statusRoutes);

app.use((_req, res) => {
  res.status(404).json({ error: 'Route not found', code: 'NOT_FOUND' });
});

app.use(errorHandler);

async function ensurePrivacyColumns() {
  try {
    await query(
      `ALTER TABLE user_profiles
         ADD COLUMN IF NOT EXISTS last_seen_visibility TEXT NOT NULL DEFAULT 'everyone',
         ADD COLUMN IF NOT EXISTS last_seen_except_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
         ADD COLUMN IF NOT EXISTS status_visibility TEXT NOT NULL DEFAULT 'contacts',
         ADD COLUMN IF NOT EXISTS status_except_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
         ADD COLUMN IF NOT EXISTS status_only_ids JSONB NOT NULL DEFAULT '[]'::jsonb`
    );
  } catch (err) {
    console.warn('[mitrachat-server] Privacy column check warning:', err instanceof Error ? err.message : err);
  }
}

const server = http.createServer(app);
attachWebSocketServer(server);

server.listen(env.PORT, '0.0.0.0', () => {
  ensurePrivacyColumns();
  console.log(`[mitrachat-server] Listening on http://0.0.0.0:${env.PORT}`);
  console.log(
    `[mitrachat-server] Storage=${isStorageConfigured ? 'Neon Object Storage' : 'OFF'} | LiveKit=${isLiveKitConfigured ? 'ON' : 'NOT_SET'} | SMTP=${isSmtpConfigured ? 'ON' : 'DEV_CONSOLE'}`
  );
});
