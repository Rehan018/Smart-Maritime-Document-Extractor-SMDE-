import { EXTRACTION_PROMPT_TEMPLATE } from './extraction.prompt';
import { PromptBuildOptions, PromptContext } from './prompt.types';

const buildContextHints = (context: PromptContext) => {
  return ['Document context:', `- File name: ${context.fileName}`, `- MIME type: ${context.mimeType}`];
};

export const buildExtractionPrompt = (
  context: PromptContext,
  options: PromptBuildOptions = {}
) => {
  const promptParts = [
    EXTRACTION_PROMPT_TEMPLATE,
    '',
    ...buildContextHints(context),
  ];

  if (options.extraInstructions && options.extraInstructions.length > 0) {
    promptParts.push('', 'Additional instructions:');
    promptParts.push(...options.extraInstructions.map((instruction) => `- ${instruction}`));
  }

  return promptParts.join('\n').trim();
};
