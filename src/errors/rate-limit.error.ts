import { ApiError } from './api.error';

export class RateLimitError extends ApiError {
  constructor(retryAfterMs: number) {
    super(429, 'Too many requests. Try again later.', 'RATE_LIMITED', {
      retryAfterMs,
    });
  }
}
