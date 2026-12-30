import { z } from 'zod';

export const uuidSchema = z.string().uuid();

export const registerSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  displayName: z.string().trim().min(2).max(64),
  inviteCode: z.string().trim().max(40).optional(),
  requestAccess: z.boolean().optional(),
  uniqueHandle: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{3,28}$/, 'Handle must be 3-28 lowercase letters, numbers, or underscores')
    .optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
  deviceName: z.string().trim().max(120).optional(),
  platform: z.enum(['android', 'ios', 'web']).optional(),
});

export const verifyEmailSchema = z.object({
  email: z.string().trim().email(),
  code: z.string().trim().regex(/^\d{6}$/, 'Verification code must be 6 digits'),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email(),
});

export const resetPasswordSchema = z.object({
  email: z.string().trim().email(),
  code: z.string().trim().regex(/^\d{6}$/),
  newPassword: z.string().min(8).max(128),
});

export const createInviteSchema = z.object({
  email: z.string().trim().email().optional(),
  maxUses: z.number().int().min(1).max(25).default(1),
  expiresInDays: z.number().int().min(1).max(90).default(7),
  note: z.string().trim().max(200).optional(),
});

export const updateProfileSchema = z.object({
  displayName: z.string().trim().min(2).max(64).optional(),
  bio: z.string().trim().max(300).optional(),
  uniqueHandle: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{3,28}$/)
    .optional(),
  avatarObjectKey: z.string().trim().max(400).nullable().optional(),
  showLastSeen: z.boolean().optional(),
  showOnlineStatus: z.boolean().optional(),
  showReadReceipts: z.boolean().optional(),
  isPrivateAccount: z.boolean().optional(),
  allowProfilePhotoVisibility: z.enum(['everyone_approved', 'contacts', 'nobody']).optional(),
});

export const sendMessageSchema = z.object({
  clientMessageId: z.string().trim().max(100).optional(),
  messageType: z.enum(['text', 'image', 'video', 'document', 'audio', 'voice']).default('text'),
  body: z.string().max(10000).default(''),
  replyToMessageId: z.string().uuid().optional().nullable(),
  silent: z.boolean().optional(),
  scheduledFor: z.string().datetime().optional().nullable(),
  attachment: z
    .object({
      objectKey: z.string().trim().min(1).max(500),
      fileName: z.string().trim().min(1).max(255),
      mimeType: z.string().trim().min(1).max(150),
      fileSizeBytes: z.number().int().min(0).max(100 * 1024 * 1024),
      durationMs: z.number().int().min(0).max(3600_000).optional(),
      width: z.number().int().positive().max(10000).optional(),
      height: z.number().int().positive().max(10000).optional(),
    })
    .optional(),
});
