import { config } from 'dotenv';
import { z } from 'zod';

config();

const databaseUrlSchema = z.string().min(1).superRefine((value, ctx) => {
  let parsed: URL;

  try {
    parsed = new URL(value);
  } catch {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'DATABASE_URL must be a valid connection string',
    });
    return;
  }

  if (!['postgresql:', 'postgres:'].includes(parsed.protocol)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'DATABASE_URL must use the PostgreSQL protocol',
    });
  }
});

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(8080),
  DATABASE_URL: databaseUrlSchema,
  LLM_PROVIDER: z.enum(['gemini', 'openai', 'anthropic', 'groq', 'mistral', 'ollama']).default('ollama'),
  LLM_MODEL: z.string().min(1).default('gpt-oss:20b'),
  LLM_API_KEY: z.string().optional(),
  OLLAMA_BASE_URL: z.string().url().default('https://ollama.merai.app'),
  MAX_FILE_SIZE_MB: z.coerce.number().default(10),
  LLM_TIMEOUT_MS: z.coerce.number().default(30000),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().default(60000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().default(10),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  API_PREFIX: z.string().default('/api'),
}).superRefine((data, ctx) => {
  if (data.LLM_PROVIDER !== 'ollama' && !data.LLM_API_KEY) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "LLM_API_KEY is required when LLM_PROVIDER is not 'ollama'",
      path: ['LLM_API_KEY'],
    });
  }
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  process.stderr.write('Invalid or missing environment variables:\n');
  process.stderr.write(`${JSON.stringify(parsed.error.format(), null, 2)}\n`);
  process.exit(1);
}

export const env = parsed.data;
