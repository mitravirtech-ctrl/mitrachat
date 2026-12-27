import 'dotenv/config';
import { spawn } from 'child_process';
import path from 'path';

const BASE = 'http://127.0.0.1:4099';

async function waitForHealth(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE}/health`);
      if (r.ok) return await r.json();
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('Server did not become healthy in time');
}

async function req(method: string, route: string, body?: unknown, token?: string) {
  const res = await fetch(`${BASE}${route}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`${method} ${route} -> ${res.status}: ${JSON.stringify(data)}`);
  }
  return data;
}

async function main() {
  const serverPath = path.resolve(__dirname, '../../dist/index.js');
  const child = spawn(process.execPath, [serverPath], {
    env: { ...process.env, PORT: '4099' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', (d) => process.stderr.write(`[srv-err] ${d}`));

  try {
    const health = await waitForHealth();
    console.log('1. HEALTH OK:', health);

    const ownerLogin = await req('POST', '/api/auth/login', {
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
      deviceName: 'SmokeTest',
      platform: 'android',
    });
    const ownerToken = ownerLogin.accessToken;
    console.log('2. OWNER LOGIN OK:', ownerLogin.user.email, ownerLogin.user.role);

    const inviteRes = await req('POST', '/api/invitations', { maxUses: 2, expiresInDays: 1, note: 'Smoke test' }, ownerToken);
    const inviteCode = inviteRes.invitation.code;
    console.log('3. INVITE CREATED:', inviteCode);

    const suffix = Date.now();
    const emailA = `smoke_a_${suffix}@test.local`;
    const emailB = `smoke_b_${suffix}@test.local`;

    const regA = await req('POST', '/api/auth/register', {
      email: emailA,
      password: 'TestPassword!123',
      displayName: 'Smoke Alice',
      inviteCode,
    });
    const regB = await req('POST', '/api/auth/register', {
      email: emailB,
      password: 'TestPassword!123',
      displayName: 'Smoke Bob',
      inviteCode,
    });
    console.log('4. REGISTER INVITE-ONLY OK:', regA.accountStatus, regB.accountStatus);

    await req('POST', '/api/auth/verify-email', { email: emailA, code: regA.devVerificationCode });
    await req('POST', '/api/auth/verify-email', { email: emailB, code: regB.devVerificationCode });
    console.log('5. EMAIL VERIFICATION OK');

    const loginA = await req('POST', '/api/auth/login', { email: emailA, password: 'TestPassword!123' });
    const loginB = await req('POST', '/api/auth/login', { email: emailB, password: 'TestPassword!123' });
    const tokenA = loginA.accessToken;
    const tokenB = loginB.accessToken;
    console.log('6. USER A & B LOGIN OK');

    const conv = await req('POST', '/api/conversations/direct', { peerUserId: loginB.user.id }, tokenA);
    const convId = conv.conversationId;
    console.log('7. DIRECT CONVERSATION CREATED:', convId);

    const sent = await req(
      'POST',
      `/api/messages/conversation/${convId}`,
      { messageType: 'text', body: 'Hello Bob! Persisted in Neon.' },
      tokenA
    );
    const msgId = sent.message.id;
    console.log('8. MESSAGE SENT:', msgId);

    const history = await req('GET', `/api/messages/conversation/${convId}`, undefined, tokenB);
    if (history.messages.length !== 1 || history.messages[0].id !== msgId) {
      throw new Error('Message persistence check failed');
    }
    console.log('9. MESSAGE PERSISTENCE VERIFIED:', history.messages[0].body);

    await req('POST', `/api/messages/${msgId}/reactions`, { emoji: '👍' }, tokenB);
    await req('POST', `/api/conversations/${convId}/read`, {}, tokenB);
    await req('PATCH', `/api/messages/${msgId}`, { body: 'Hello Bob! Edited in Neon.' }, tokenA);
    console.log('10. REACTION, READ RECEIPT & EDIT OK');

    const upload = await req(
      'POST',
      '/api/media/upload-url',
      { conversationId: convId, fileName: 'hello.png', contentType: 'image/png', fileSizeBytes: 12345 },
      tokenA
    );
    console.log('11. NEON OBJECT STORAGE PRESIGNED UPLOAD URL OK:', upload.storageProvider, Boolean(upload.uploadUrl));

    const callInit = await req('POST', '/api/calls/initiate', { calleeId: loginB.user.id, conversationId: convId, callType: 'audio' }, tokenA);
    await req('POST', `/api/calls/${callInit.call.id}/end`, {}, tokenA);
    const callHistory = await req('GET', '/api/calls/history', undefined, tokenB);
    console.log('12. CALL INITIATE/END/HISTORY OK:', callHistory.calls.length, 'livekitConfigured:', callInit.livekit.configured);

    // Cleanup smoke test users & invite
    await req('DELETE', `/api/admin/users/${loginA.user.id}`, undefined, ownerToken);
    await req('DELETE', `/api/admin/users/${loginB.user.id}`, undefined, ownerToken);
    await req('DELETE', `/api/invitations/${inviteRes.invitation.id}`, undefined, ownerToken).catch(() => {});
    console.log('13. CLEANUP OK — ALL BACKEND SMOKE TESTS PASSED!');
  } finally {
    child.kill();
  }
}

main().catch((err) => {
  console.error('SMOKE TEST FAILED:', err);
  process.exit(1);
});
