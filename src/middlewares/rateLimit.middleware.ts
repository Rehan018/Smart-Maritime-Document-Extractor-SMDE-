import { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { RateLimitError } from '../errors';

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const entries = new Map<string, RateLimitEntry>();

const getClientKey = (req: Request) => {
  const forwardedFor = req.header('x-forwarded-for');

  if (forwardedFor) {
    return forwardedFor.split(',')[0]?.trim() || req.ip || 'unknown';
  }

  return req.ip || 'unknown';
};

const cleanupExpiredEntries = (now: number) => {
  for (const [key, entry] of entries) {
    if (entry.resetAt <= now) {
      entries.delete(key);
    }
  }
};

export const extractRateLimit = (req: Request, res: Response, next: NextFunction) => {
  const now = Date.now();
  cleanupExpiredEntries(now);

  const key = getClientKey(req);
  const current = entries.get(key);

  if (!current || current.resetAt <= now) {
    entries.set(key, {
      count: 1,
      resetAt: now + env.RATE_LIMIT_WINDOW_MS,
    });
    next();
    return;
  }

  if (current.count >= env.RATE_LIMIT_MAX_REQUESTS) {
    const retryAfterMs = Math.max(current.resetAt - now, 0);
    res.setHeader('Retry-After', Math.ceil(retryAfterMs / 1000));
    next(new RateLimitError(retryAfterMs));
    return;
  }

  current.count += 1;
  entries.set(key, current);
  next();
};
