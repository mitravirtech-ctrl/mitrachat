import nodemailer from 'nodemailer';
import { env, isSmtpConfigured } from '../config/env';

let transporter: nodemailer.Transporter | null = null;

function getTransporter(): nodemailer.Transporter {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
    });
  }
  return transporter;
}

export async function sendMail(params: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<{ delivered: boolean; mode: 'smtp' | 'console' }> {
  if (!isSmtpConfigured) {
    console.log(
      `\n[email:dev-preview] SMTP not configured.\n  To: ${params.to}\n  Subject: ${params.subject}\n  Body: ${params.text}\n`
    );
    return { delivered: false, mode: 'console' };
  }

  await getTransporter().sendMail({
    from: env.SMTP_FROM,
    to: params.to,
    subject: params.subject,
    text: params.text,
    html: params.html,
  });

  return { delivered: true, mode: 'smtp' };
}

export async function sendVerificationEmail(to: string, displayName: string, code: string) {
  return sendMail({
    to,
    subject: 'Verify your MitraChat email',
    text: `Hi ${displayName},\n\nYour MitraChat email verification code is: ${code}\n\nThis code expires in 30 minutes.\nIf you did not create an account, you can ignore this email.`,
  });
}

export async function sendPasswordResetEmail(to: string, displayName: string, code: string) {
  return sendMail({
    to,
    subject: 'Reset your MitraChat password',
    text: `Hi ${displayName},\n\nYour MitraChat password reset code is: ${code}\n\nThis code expires in 20 minutes.\nIf you did not request a password reset, please ignore this email.`,
  });
}

export async function sendInvitationEmail(to: string, inviterName: string, code: string, note?: string | null) {
  const noteLine = note ? `\nNote: ${note}\n` : '';
  return sendMail({
    to,
    subject: `${inviterName} invited you to MitraChat`,
    text: `Hi,\n\n${inviterName} has invited you to join MitraChat (private messaging).\n\nYour invitation code is: ${code}${noteLine}\nOpen the MitraChat app and register with this code.`,
  });
}
