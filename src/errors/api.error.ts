import { BaseError } from './base.error';

export class ApiError extends BaseError {
  constructor(
    statusCode: number,
    message: string,
    errorCode: string = 'INTERNAL_ERROR',
    details: Record<string, unknown> = {},
    isOperational: boolean = true
  ) {
    super(statusCode, errorCode, message, details, isOperational);
    Error.captureStackTrace?.(this, ApiError);
  }
}
