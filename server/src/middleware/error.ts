import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';

export class HttpError extends Error {
  statusCode: number;
  code: string;
  constructor(statusCode: number, message: string, code = 'ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'Validation failed',
      code: 'VALIDATION_ERROR',
      details: err.flatten().fieldErrors,
    });
    return;
  }

  if (err instanceof HttpError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }

  const anyErr = err as { statusCode?: number; code?: string; message?: string };
  if (anyErr?.code === '23505') {
    res.status(409).json({ error: 'A record with that unique value already exists.', code: 'DUPLICATE' });
    return;
  }
  if (anyErr?.code === '22P02') {
    res.status(400).json({ error: 'Invalid identifier format.', code: 'INVALID_ID' });
    return;
  }

  const status = anyErr?.statusCode && anyErr.statusCode >= 400 ? anyErr.statusCode : 500;
  if (status >= 500) {
    console.error('[server-error]', err);
  }
  res.status(status).json({
    error: status >= 500 ? 'Internal server error' : anyErr?.message || 'Request failed',
    code: anyErr?.code || 'INTERNAL_ERROR',
  });
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}
