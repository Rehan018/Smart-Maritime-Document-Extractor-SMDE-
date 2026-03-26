import { env } from '../../config/env';
import { LLMProviderError, LLMTimeoutError } from '../../errors/llm.errors';
import { withTimeout, TimeoutError } from '../utils/timeout';
import { LLMExtractInput, LLMProviderOutput, LLMTextInput } from '../llm.types';

export interface LLMProvider {
  extractDocument(input: LLMExtractInput): Promise<LLMProviderOutput>;
  generateText(input: LLMTextInput): Promise<LLMProviderOutput>;
  checkHealth(): Promise<boolean>;
}

const getErrorMessage = (error: unknown): string => {
  return error instanceof Error ? error.message : 'Unknown provider error';
};

export abstract class BaseLLMProvider implements LLMProvider {
  protected constructor(
    protected readonly providerName: string,
    protected readonly modelName: string
  ) {}

  async extractDocument(input: LLMExtractInput): Promise<LLMProviderOutput> {
    const rawResponse = await this.fetchRawResponse((signal) =>
      this.generateRawDocumentResponse(input, signal)
    );

    return {
      rawResponse,
      provider: this.providerName,
      model: this.modelName,
    };
  }

  async generateText(input: LLMTextInput): Promise<LLMProviderOutput> {
    const rawResponse = await this.fetchRawResponse((signal) =>
      this.generateRawTextResponse(input, signal)
    );

    return {
      rawResponse,
      provider: this.providerName,
      model: this.modelName,
    };
  }

  private async fetchRawResponse(
    request: (signal: AbortSignal) => Promise<string>
  ): Promise<string> {
    try {
      return await withTimeout(
        (signal) => request(signal),
        env.LLM_TIMEOUT_MS,
        `LLM request timed out after ${env.LLM_TIMEOUT_MS}ms.`
      );
    } catch (error) {
      if (error instanceof LLMProviderError) {
        throw error;
      }

      if (error instanceof TimeoutError) {
        throw new LLMTimeoutError(error.message, {
          provider: this.providerName,
          model: this.modelName,
        });
      }

      throw new LLMProviderError(502, 'LLM provider request failed.', 'LLM_PROVIDER_ERROR', {
        provider: this.providerName,
        model: this.modelName,
        details: { message: getErrorMessage(error) },
      });
    }
  }

  protected abstract generateRawDocumentResponse(
    input: LLMExtractInput,
    signal: AbortSignal
  ): Promise<string>;

  protected abstract generateRawTextResponse(
    input: LLMTextInput,
    signal: AbortSignal
  ): Promise<string>;

  abstract checkHealth(): Promise<boolean>;
}
