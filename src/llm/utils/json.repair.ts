import { LLMProviderOutput } from '../llm.types';
import { LLMProvider } from '../providers/base.provider';
import { REPAIR_PROMPT_TEMPLATE } from '../prompts';

interface RepairJsonWithLLMInput {
  provider: LLMProvider;
  rawResponse: string;
}

interface RawResponseTraceInput {
  originalRawResponse: string;
  finalRawResponse: string;
  repaired: boolean;
}

const RAW_RESPONSE_PLACEHOLDER = '{{rawResponse}}';

export const buildRepairPrompt = (rawResponse: string): string => {
  return REPAIR_PROMPT_TEMPLATE.replace(RAW_RESPONSE_PLACEHOLDER, rawResponse).trim();
};

export const repairJsonWithLLM = async ({
  provider,
  rawResponse,
}: RepairJsonWithLLMInput): Promise<LLMProviderOutput> => {
  return provider.generateText({
    prompt: buildRepairPrompt(rawResponse),
  });
};

export const formatRawResponseTrace = ({
  originalRawResponse,
  finalRawResponse,
  repaired,
}: RawResponseTraceInput): string => {
  if (!repaired || originalRawResponse === finalRawResponse) {
    return finalRawResponse;
  }

  return ['Original response:', originalRawResponse, 'Repair response:', finalRawResponse].join(
    '\n\n'
  );
};
