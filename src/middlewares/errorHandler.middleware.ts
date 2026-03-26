import { Request, Response, NextFunction } from 'express';
import { BaseError } from '../errors/base.error';
import { logger } from '../config/logger';

export const errorHandler = (
  err: Error | BaseError,
  req: Request,
  res: Response,
  _next: NextFunction
) => {
  let statusCode = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'Unexpected server error';
  let details: Record<string, unknown> = {};

  if (err instanceof BaseError) {
    statusCode = err.statusCode;
    code = err.code;
    message = err.message;
    details = err.details;

    logger.warn({ reqId: req.id, code, message, details }, 'Request failed');
  } else {
    logger.error({ reqId: req.id, err }, 'Unhandled request error');
  }

  const errorBody: Record<string, unknown> = {
    code,
    message,
    details,
  };

  if (typeof details.retryAfterMs === 'number') {
    errorBody.retryAfterMs = details.retryAfterMs;
  }

  res.status(statusCode).json(errorBody);
};
