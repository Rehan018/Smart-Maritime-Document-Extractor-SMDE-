import { NextFunction, Request, Response } from 'express';
import { logger } from '../config/logger';
import { ApiError } from '../errors';

export const notFoundHandler = (req: Request, _res: Response, next: NextFunction) => {
  logger.warn({ reqId: req.id, url: req.originalUrl, method: req.method }, 'Route not found');
  next(
    new ApiError(404, `Route ${req.method} ${req.originalUrl} was not found.`, 'NOT_FOUND', {
      method: req.method,
      path: req.originalUrl,
    })
  );
};
