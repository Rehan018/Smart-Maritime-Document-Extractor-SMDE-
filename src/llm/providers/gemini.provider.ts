import { env } from '../../config/env';
import { LLMProviderError } from '../../errors/llm.errors';
import { BaseLLMProvider } from './base.provider';
import { LLMExtractInput, LLMTextInput } from '../llm.types';

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
  }>;
  promptFeedback?: unknown;
}

export class GeminiProvider extends BaseLLMProvider {
  private readonly apiKey: string;
  private readonly endpoint: string;

  constructor() {
    super('gemini', env.LLM_MODEL);
    this.apiKey = env.LLM_API_KEY ?? '';
    this.endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${env.LLM_MODEL}:generateContent`;
  }

  private async generateContent(
    parts: Array<Record<string, unknown>>,
    signal: AbortSignal
  ): Promise<string> {
    const response = await fetch(this.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': this.apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts,
          },
        ],
      }),
      signal,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'Unknown provider response');

      throw new LLMProviderError(502, `Gemini request failed with status ${response.status}.`, 'LLM_PROVIDER_ERROR', {
        provider: 'gemini',
        model: env.LLM_MODEL,
        details: { errorText },
      });
    }

    const data = (await response.json()) as GeminiGenerateContentResponse;
    const rawResponse = data.candidates?.[0]?.content?.parts
      ?.map((part) => part.text ?? '')
      .join('\n')
      .trim();

    if (!rawResponse) {
      throw new LLMProviderError(502, 'Gemini returned an empty response.', 'LLM_PROVIDER_EMPTY_RESPONSE', {
        provider: 'gemini',
        model: env.LLM_MODEL,
        details: { promptFeedback: data.promptFeedback },
      });
    }

    return rawResponse;
  }

  protected async generateRawDocumentResponse(
    input: LLMExtractInput,
    signal: AbortSignal
  ): Promise<string> {
    return this.generateContent(
      [
        { text: input.prompt },
        {
          inline_data: {
            mime_type: input.mimeType,
            data: input.base64Content,
          },
        },
      ],
      signal
    );
  }

  protected async generateRawTextResponse(
    input: LLMTextInput,
    signal: AbortSignal
  ): Promise<string> {
    return this.generateContent([{ text: input.prompt }], signal);
  }

  async checkHealth(): Promise<boolean> {
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${this.apiKey}`);
      return response.ok;
    } catch {
      return false;
    }
  }
}
