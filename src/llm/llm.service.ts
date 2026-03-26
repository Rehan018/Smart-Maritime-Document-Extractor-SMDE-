import { logger } from '../config/logger';
import { LLMParseError, LLMProviderError, LLMTimeoutError } from '../errors/llm.errors';
import { getLLMProvider } from './llm.factory';
import {
  ConfidenceLevel,
  LLMExtractOutput,
  LLMStructuredOutput,
  LLMParsedExtraction,
  LLMProviderOutput,
  JsonObject,
} from './llm.types';
import { buildLowConfidenceRetryPrompt } from './prompts';
import { parseJsonObjectFromText } from './utils/json.parser';
import { formatRawResponseTrace, repairJsonWithLLM } from './utils/json.repair';
import { LLMProvider } from './providers/base.provider';
import { validateExtractionShape } from './schemas/extraction.schema';

interface ExtractionAttemptResult {
  rawResponse: string;
  provider: string;
  model: string;
  parsed: LLMParsedExtraction;
  confidence: ConfidenceLevel;
  repaired: boolean;
}

interface StructuredAttemptResult<T extends JsonObject> {
  rawResponse: string;
  provider: string;
  model: string;
  parsed: T;
  repaired: boolean;
}

const confidenceScore: Record<ConfidenceLevel, number> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
};

export interface ExtractWithLLMInput {
  base64Content: string;
  mimeType: string;
  fileName: string;
  prompt: string;
}

const toProviderInput = (input: ExtractWithLLMInput, prompt: string) => {
  return {
    base64Content: input.base64Content,
    mimeType: input.mimeType,
    fileName: input.fileName,
    prompt,
  };
};

const selectBetterResult = (
  original: ExtractionAttemptResult,
  retry: ExtractionAttemptResult
): ExtractionAttemptResult => {
  return confidenceScore[retry.confidence] > confidenceScore[original.confidence] ? retry : original;
};

const normalizeConfidence = (value: unknown): ConfidenceLevel => {
  if (typeof value !== 'string') {
    return 'LOW';
  }

  const normalized = value.trim().toUpperCase();

  if (normalized === 'HIGH' || normalized === 'MEDIUM' || normalized === 'LOW') {
    return normalized;
  }

  return 'LOW';
};

interface ParseProviderOutputOptions {
  rawResponse?: string;
  repaired?: boolean;
}

const parseProviderOutput = (
  response: LLMProviderOutput,
  options: ParseProviderOutputOptions = {}
): ExtractionAttemptResult => {
  try {
    const rawParsed = parseJsonObjectFromText<LLMParsedExtraction>(response.rawResponse);
    const validated = validateExtractionShape(rawParsed);

    if (!validated) {
      throw new LLMParseError('LLM response does not match the required extraction schema.', {
        provider: response.provider,
        model: response.model,
        rawResponse: response.rawResponse,
      });
    }

    const parsed: LLMParsedExtraction = { ...rawParsed, ...validated };
    const repaired = options.repaired ?? false;
    const rawResponse =
      options.rawResponse ??
      formatRawResponseTrace({
        originalRawResponse: response.rawResponse,
        finalRawResponse: response.rawResponse,
        repaired,
      });

    return {
      provider: response.provider,
      model: response.model,
      rawResponse,
      parsed,
      confidence: normalizeConfidence(validated.confidence),
      repaired,
    };
  } catch (error) {
    if (error instanceof LLMParseError) {
      throw new LLMParseError(error.message, {
        provider: response.provider,
        model: response.model,
        rawResponse: response.rawResponse,
      });
    }

    throw error;
  }
};

const parseStructuredProviderOutput = <T extends JsonObject>(
  response: LLMProviderOutput,
  options: ParseProviderOutputOptions = {}
): StructuredAttemptResult<T> => {
  try {
    const parsed = parseJsonObjectFromText<T>(response.rawResponse);
    const repaired = options.repaired ?? false;
    const rawResponse =
      options.rawResponse ??
      formatRawResponseTrace({
        originalRawResponse: response.rawResponse,
        finalRawResponse: response.rawResponse,
        repaired,
      });

    return {
      provider: response.provider,
      model: response.model,
      rawResponse,
      parsed,
      repaired,
    };
  } catch (error) {
    if (error instanceof LLMParseError) {
      throw new LLMParseError(error.message, {
        provider: response.provider,
        model: response.model,
        rawResponse: response.rawResponse,
      });
    }

    throw error;
  }
};

interface LLMErrorMetadata {
  repaired?: boolean;
  retried?: boolean;
}

const withLLMErrorMetadata = (error: unknown, metadata: LLMErrorMetadata) => {
  if (error instanceof LLMParseError) {
    return new LLMParseError(error.message, {
      provider: error.provider,
      model: error.model,
      rawResponse: error.rawResponse,
      repaired: metadata.repaired ?? error.repaired,
      retried: metadata.retried ?? error.retried,
      details: error.details,
    });
  }

  if (error instanceof LLMTimeoutError) {
    return new LLMTimeoutError(error.message, {
      provider: error.provider,
      model: error.model,
      rawResponse: error.rawResponse,
      repaired: metadata.repaired ?? error.repaired,
      retried: metadata.retried ?? error.retried,
      details: error.details,
    });
  }

  if (error instanceof LLMProviderError) {
    return new LLMProviderError(error.statusCode, error.message, error.errorCode, {
      provider: error.provider,
      model: error.model,
      rawResponse: error.rawResponse,
      repaired: metadata.repaired ?? error.repaired,
      retried: metadata.retried ?? error.retried,
      details: error.details,
    });
  }

  return error;
};

export class LLMService {
  constructor(private readonly provider: LLMProvider = getLLMProvider()) {}

  async checkHealth(): Promise<boolean> {
    return this.provider.checkHealth();
  }

  private formatRetryTrace(initialResult: ExtractionAttemptResult, retryResult: ExtractionAttemptResult) {
    return [
      'Initial attempt:',
      initialResult.rawResponse,
      'Retry attempt:',
      retryResult.rawResponse,
    ].join('\n\n');
  }

  private buildFinalResult(
    selectedResult: ExtractionAttemptResult,
    initialResult: ExtractionAttemptResult,
    retryResult?: ExtractionAttemptResult
  ): LLMExtractOutput {
    if (!retryResult) {
      return {
        ...selectedResult,
        initialRawResponse: initialResult.rawResponse,
        finalRawResponse: selectedResult.rawResponse,
        retried: false,
      };
    }

    return {
      ...selectedResult,
      rawResponse: this.formatRetryTrace(initialResult, retryResult),
      initialRawResponse: initialResult.rawResponse,
      retryRawResponse: retryResult.rawResponse,
      finalRawResponse: selectedResult.rawResponse,
      retried: true,
    };
  }

  private async executeExtractionAttempt(
    input: ExtractWithLLMInput,
    prompt: string
  ): Promise<ExtractionAttemptResult> {
    const llmInput = toProviderInput(input, prompt);
    const initialResponse = await this.provider.extractDocument(llmInput);

    try {
      return parseProviderOutput(initialResponse);
    } catch (error) {
      if (!(error instanceof LLMParseError)) {
        throw error;
      }

      logger.warn(
        { provider: initialResponse.provider, model: initialResponse.model },
        'Retrying extraction after JSON parse failure'
      );

      let repairResponse: LLMProviderOutput;

      try {
        repairResponse = await repairJsonWithLLM({
          provider: this.provider,
          rawResponse: initialResponse.rawResponse,
        });
      } catch (repairRequestError) {
        throw withLLMErrorMetadata(repairRequestError, { repaired: true });
      }

      try {
        return parseProviderOutput(repairResponse, {
          rawResponse: formatRawResponseTrace({
            originalRawResponse: initialResponse.rawResponse,
            finalRawResponse: repairResponse.rawResponse,
            repaired: true,
          }),
          repaired: true,
        });
      } catch (repairError) {
        if (repairError instanceof LLMParseError) {
          throw new LLMParseError(
            'Failed to parse JSON from LLM response after repair retry.',
            {
              provider: repairResponse.provider,
              model: repairResponse.model,
              rawResponse: formatRawResponseTrace({
                originalRawResponse: initialResponse.rawResponse,
                finalRawResponse: repairResponse.rawResponse,
                repaired: true,
              }),
              repaired: true,
            }
          );
        }

        if (repairError instanceof LLMProviderError) {
          throw new LLMProviderError(
            repairError.statusCode,
            repairError.message,
            repairError.errorCode,
            {
              provider: repairError.provider ?? initialResponse.provider,
              model: repairError.model ?? initialResponse.model,
              rawResponse: repairError.rawResponse ?? initialResponse.rawResponse,
              repaired: true,
              details: repairError.details,
            }
          );
        }

        throw repairError;
      }
    }
  }

  private async executeStructuredPromptAttempt<T extends JsonObject>(
    prompt: string
  ): Promise<StructuredAttemptResult<T>> {
    const initialResponse = await this.provider.generateText({ prompt });

    try {
      return parseStructuredProviderOutput<T>(initialResponse);
    } catch (error) {
      if (!(error instanceof LLMParseError)) {
        throw error;
      }

      logger.warn(
        { provider: initialResponse.provider, model: initialResponse.model },
        'Retrying structured LLM call after JSON parse failure'
      );

      let repairResponse: LLMProviderOutput;

      try {
        repairResponse = await repairJsonWithLLM({
          provider: this.provider,
          rawResponse: initialResponse.rawResponse,
        });
      } catch (repairRequestError) {
        throw withLLMErrorMetadata(repairRequestError, { repaired: true });
      }

      try {
        return parseStructuredProviderOutput<T>(repairResponse, {
          rawResponse: formatRawResponseTrace({
            originalRawResponse: initialResponse.rawResponse,
            finalRawResponse: repairResponse.rawResponse,
            repaired: true,
          }),
          repaired: true,
        });
      } catch (repairError) {
        if (repairError instanceof LLMParseError) {
          throw new LLMParseError(
            'Failed to parse JSON from LLM response after repair retry.',
            {
              provider: repairResponse.provider,
              model: repairResponse.model,
              rawResponse: formatRawResponseTrace({
                originalRawResponse: initialResponse.rawResponse,
                finalRawResponse: repairResponse.rawResponse,
                repaired: true,
              }),
              repaired: true,
            }
          );
        }

        if (repairError instanceof LLMProviderError) {
          throw new LLMProviderError(
            repairError.statusCode,
            repairError.message,
            repairError.errorCode,
            {
              provider: repairError.provider ?? initialResponse.provider,
              model: repairError.model ?? initialResponse.model,
              rawResponse: repairError.rawResponse ?? initialResponse.rawResponse,
              repaired: true,
              details: repairError.details,
            }
          );
        }

        throw repairError;
      }
    }
  }

  async extractDocument(input: ExtractWithLLMInput): Promise<LLMExtractOutput> {
    const initialResult = await this.executeExtractionAttempt(input, input.prompt);

    if (initialResult.confidence !== 'LOW') {
      return this.buildFinalResult(initialResult, initialResult);
    }

    try {
      const retryResult = await this.executeExtractionAttempt(
        input,
        buildLowConfidenceRetryPrompt(input.prompt, {
          fileName: input.fileName,
          mimeType: input.mimeType,
        })
      );
      const selectedResult = selectBetterResult(initialResult, retryResult);

      return this.buildFinalResult(selectedResult, initialResult, retryResult);
    } catch (error) {
      const retryError = withLLMErrorMetadata(error, { retried: true });

      logger.warn(
        {
          err: retryError,
          provider: initialResult.provider,
          model: initialResult.model,
        },
        'Low-confidence retry failed, using initial extraction'
      );

      return this.buildFinalResult(initialResult, initialResult);
    }
  }

  async generateStructuredJson<T extends JsonObject>(
    prompt: string
  ): Promise<LLMStructuredOutput<T>> {
    const result = await this.executeStructuredPromptAttempt<T>(prompt);

    return {
      provider: result.provider,
      model: result.model,
      rawResponse: result.rawResponse,
      parsed: result.parsed,
      initialRawResponse: result.rawResponse,
      finalRawResponse: result.rawResponse,
      repaired: result.repaired,
    };
  }
}
