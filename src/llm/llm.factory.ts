import { env } from '../config/env';
import { ApiError } from '../utils/apiError';
import { GeminiProvider } from './providers/gemini.provider';
import { OllamaProvider } from './providers/ollama.provider';
import { LLMProvider } from './providers/base.provider';

export const getLLMProvider = (): LLMProvider => {
  switch (env.LLM_PROVIDER) {
    case 'gemini':
      return new GeminiProvider();
    case 'ollama':
      return new OllamaProvider();
    default:
      throw new ApiError(500, `Unsupported LLM provider: ${env.LLM_PROVIDER}.`, 'LLM_PROVIDER_UNSUPPORTED', {
        provider: env.LLM_PROVIDER,
      });
  }
};
