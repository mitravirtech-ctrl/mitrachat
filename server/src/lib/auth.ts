import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';

const SCRYPT_KEYLEN = 64;

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, { N: 16384, r: 8, p: 1 }, (err, derived) => {
      if (err) return reject(err);
      resolve(`scrypt:${salt}:${derived.toString('hex')}`);
    });
  });
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  return new Promise((resolve) => {
    crypto.scrypt(password, salt, keyBuf.length, { N: 16384, r: 8, p: 1 }, (err, derived) => {
      if (err) return resolve(false);
      resolve(crypto.timingSafeEqual(keyBuf, derived));
    });
  });
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateSessionToken(): string {
  return crypto.randomBytes(36).toString('base64url');
}

export function generateInviteCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return `MC-${code.slice(0, 4)}-${code.slice(4)}`;
}

export function generateSixDigitCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function generateHandle(displayName: string, fallback = 'user'): string {
  const base = displayName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 14) || fallback;
  const suffix = crypto.randomBytes(2).toString('hex');
  return `${base}_${suffix}`;
}

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  role: 'owner' | 'admin' | 'user';
}

export function signAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
    issuer: 'mitrachat',
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload | null {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET, { issuer: 'mitrachat' });
    if (typeof decoded !== 'object' || !decoded || !('sub' in decoded) || !('sid' in decoded)) {
      return null;
    }
    return decoded as AccessTokenPayload;
  } catch {
    return null;
  }
}

export function makeDirectPairKey(userA: string, userB: string): string {
  return [userA, userB].sort().join(':');
}
