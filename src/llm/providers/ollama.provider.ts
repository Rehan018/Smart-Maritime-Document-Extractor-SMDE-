import { env } from '../../config/env';
import { LLMProviderError } from '../../errors/llm.errors';
import { BaseLLMProvider } from './base.provider';
import { LLMExtractInput, LLMTextInput } from '../llm.types';

interface OllamaChatResponse {
  message?: {
    content?: string;
  };
  error?: string;
}

const SUPPORTED_OLLAMA_MIME_TYPES = new Set(['image/jpeg', 'image/png']);

export class OllamaProvider extends BaseLLMProvider {
  private readonly baseUrl: string;

  constructor() {
    super('ollama', env.LLM_MODEL);
    this.baseUrl = env.OLLAMA_BASE_URL.replace(/\/$/, '');
  }

  private async sendChatRequest(
    content: string,
    signal: AbortSignal,
    imageBase64?: string
  ): Promise<string> {
    const message: { role: string; content: string; images?: string[] } = {
      role: 'user',
      content,
    };

    if (imageBase64) {
      message.images = [imageBase64];
    }

    const response = await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: env.LLM_MODEL,
        stream: false,
        messages: [message],
      }),
      signal,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'Unknown provider response');

      throw new LLMProviderError(502, `Ollama request failed with status ${response.status}.`, 'LLM_PROVIDER_ERROR', {
        provider: 'ollama',
        model: env.LLM_MODEL,
        details: { errorText },
      });
    }

    const data = (await response.json()) as OllamaChatResponse;
    const rawResponse = data.message?.content?.trim();

    if (!rawResponse) {
      throw new LLMProviderError(502, 'Ollama returned an empty response.', 'LLM_PROVIDER_EMPTY_RESPONSE', {
        provider: 'ollama',
        model: env.LLM_MODEL,
        details: { error: data.error },
      });
    }

    return rawResponse;
  }

  protected async generateRawDocumentResponse(
    input: LLMExtractInput,
    signal: AbortSignal
  ): Promise<string> {
    if (!SUPPORTED_OLLAMA_MIME_TYPES.has(input.mimeType)) {
      throw new LLMProviderError(
        422,
        'Ollama image extraction only supports JPEG and PNG inputs in this phase.',
        'LLM_UNSUPPORTED_INPUT',
        {
          provider: 'ollama',
          model: env.LLM_MODEL,
          details: { mimeType: input.mimeType },
        }
      );
    }

    return this.sendChatRequest(`${input.prompt}\n\nFile name: ${input.fileName}`, signal, input.base64Content);
  }

  protected async generateRawTextResponse(
    input: LLMTextInput,
    signal: AbortSignal
  ): Promise<string> {
    return this.sendChatRequest(input.prompt, signal);
  }

  async checkHealth(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`);
      return response.ok;
    } catch {
      return false;
    }
  }
}
