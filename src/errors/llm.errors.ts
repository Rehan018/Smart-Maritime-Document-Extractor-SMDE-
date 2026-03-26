import { ApiError } from './api.error';

interface LLMErrorContext {
  provider?: string;
  model?: string;
  rawResponse?: string;
  repaired?: boolean;
  retried?: boolean;
  details?: unknown;
}

export class LLMError extends ApiError {
  readonly provider?: string;
  readonly model?: string;
  readonly rawResponse?: string;
  readonly repaired: boolean;
  readonly retried: boolean;

  constructor(
    statusCode: number,
    message: string,
    errorCode: string,
    context: LLMErrorContext = {}
  ) {
    super(statusCode, message, errorCode, isDetailsRecord(context.details) ? context.details : {});
    this.provider = context.provider;
    this.model = context.model;
    this.rawResponse = context.rawResponse;
    this.repaired = context.repaired ?? false;
    this.retried = context.retried ?? false;
  }
}

const isDetailsRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
};

export class LLMTimeoutError extends LLMError {
  constructor(message: string, context: LLMErrorContext = {}) {
    super(504, message, 'LLM_TIMEOUT', context);
  }
}

export class LLMParseError extends LLMError {
  constructor(message: string, context: LLMErrorContext = {}) {
    super(422, message, 'LLM_JSON_PARSE_FAIL', context);
  }
}

export class LLMProviderError extends LLMError {
  constructor(
    statusCode: number,
    message: string,
    errorCode: string = 'LLM_PROVIDER_ERROR',
    context: LLMErrorContext = {}
  ) {
    super(statusCode, message, errorCode, context);
  }
}
