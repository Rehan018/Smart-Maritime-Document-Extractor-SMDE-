import {
  JSON_ONLY_RETRY_INSTRUCTION,
  LOW_CONFIDENCE_RETRY_ACCURACY_INSTRUCTION,
  LOW_CONFIDENCE_RETRY_CONTEXT_INSTRUCTION,
  LOW_CONFIDENCE_RETRY_NOTICE,
  LOW_CONFIDENCE_RETRY_REVIEW_INSTRUCTION,
} from '../../constants/prompt.constants';
import { PromptContext } from './prompt.types';

export const LOW_CONFIDENCE_RETRY_PROMPT_TEMPLATE = `
${LOW_CONFIDENCE_RETRY_NOTICE}
${LOW_CONFIDENCE_RETRY_REVIEW_INSTRUCTION}
${LOW_CONFIDENCE_RETRY_CONTEXT_INSTRUCTION}
${LOW_CONFIDENCE_RETRY_ACCURACY_INSTRUCTION}
File name: {{fileName}}
MIME type: {{mimeType}}
${JSON_ONLY_RETRY_INSTRUCTION}
`.trim();

const FILE_NAME_PLACEHOLDER = '{{fileName}}';
const MIME_TYPE_PLACEHOLDER = '{{mimeType}}';

const fillRetryPromptTemplate = (context: PromptContext) => {
  return LOW_CONFIDENCE_RETRY_PROMPT_TEMPLATE
    .replace(FILE_NAME_PLACEHOLDER, context.fileName)
    .replace(MIME_TYPE_PLACEHOLDER, context.mimeType)
    .trim();
};

export const buildLowConfidenceRetryPrompt = (
  basePrompt: string,
  context: PromptContext
): string => {
  return [basePrompt, '', fillRetryPromptTemplate(context)].join('\n').trim();
};
