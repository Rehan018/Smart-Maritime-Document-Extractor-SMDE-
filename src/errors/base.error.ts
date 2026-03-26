export class BaseError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details: Record<string, unknown> = {},
    public readonly isOperational: boolean = true
  ) {
    super(message);
    Error.captureStackTrace?.(this, BaseError);
  }

  get errorCode() {
    return this.code;
  }
}
