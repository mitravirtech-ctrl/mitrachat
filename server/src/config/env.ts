import dotenv from 'dotenv';
import path from 'path';
import { z } from 'zod';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGIN: z.string().default('*'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  JWT_SECRET: z.string().min(24, 'JWT_SECRET must be at least 24 characters'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(604800),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),

  ADMIN_EMAIL: z.string().email().optional(),
  ADMIN_PASSWORD: z.string().min(8).optional(),
  ADMIN_DISPLAY_NAME: z.string().min(1).default('MitraChat Owner'),

  S3_ENDPOINT: z.string().optional().default('').transform((v) => v.trim()),
  S3_REGION: z.string().default('ap-southeast-1').transform((v) => v.trim()),
  S3_BUCKET: z.string().default('mitrachat-media').transform((v) => v.trim()),
  S3_ACCESS_KEY_ID: z.string().optional().default('').transform((v) => v.trim()),
  S3_SECRET_ACCESS_KEY: z.string().optional().default('').transform((v) => v.trim()),
  S3_FORCE_PATH_STYLE: z
    .string()
    .optional()
    .default('true')
    .transform((v) => v === 'true' || v === '1'),

  LIVEKIT_URL: z.string().optional().default('').transform((v) => v.trim()),
  LIVEKIT_API_KEY: z.string().optional().default('').transform((v) => v.trim()),
  LIVEKIT_API_SECRET: z.string().optional().default('').transform((v) => v.trim()),

  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: z
    .string()
    .optional()
    .default('false')
    .transform((v) => v === 'true' || v === '1'),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z.string().default('MitraChat <no-reply@mitrachat.app>'),

  EXPO_ACCESS_TOKEN: z.string().optional().default(''),
  APP_BASE_URL: z.string().default('http://localhost:4000'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid server environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

export const isStorageConfigured = Boolean(
  env.S3_ENDPOINT && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY && env.S3_BUCKET
);

export const isLiveKitConfigured = Boolean(
  env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET
);

export const isSmtpConfigured = Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
