import { JsonObject } from '../llm.types';

export const VALIDATION_PROMPT_VERSION = 'phase-22-v1';

export interface ValidationPromptDocument {
  documentType: string | null;
  officerCategory: string | null;
  holderName: string | null;
  nationality: string | null;
  documentNumber: string | null;
  issueDate: string | null;
  expiryDate: string | null;
  extractedData: JsonObject;
}

interface BuildValidationPromptInput {
  documents: ValidationPromptDocument[];
}

export const VALIDATION_PROMPT_TEMPLATE = `
You are a maritime compliance officer reviewing seafarer documents.

Analyze the extracted documents together and identify compliance risks, missing required evidence, and inconsistencies across documents.

Rules:
- Compare holder names across documents and flag mismatches.
- Compare officer category information across documents and flag inconsistencies.
- Check issue dates and expiry dates.
- Flag already expired documents as CRITICAL.
- Flag documents expiring soon when the risk is material.
- Flag missing core evidence when the document set appears incomplete for a seafarer compliance review.
- Do not invent facts that are not present in the input.
- Base the decision only on the structured document data provided.

Return ONLY valid JSON with this exact shape:
{
  "overallStatus": "OK | WARN | CRITICAL",
  "issues": [
    {
      "type": "EXPIRY | MISMATCH | MISSING | INVALID",
      "severity": "LOW | MEDIUM | HIGH | CRITICAL",
      "message": "string",
      "documentType": "string | null"
    }
  ],
  "summary": "string"
}
`.trim();

export const buildValidationPrompt = ({ documents }: BuildValidationPromptInput) => {
  return [
    VALIDATION_PROMPT_TEMPLATE,
    '',
    'Input documents JSON:',
    JSON.stringify({ documents }, null, 2),
  ].join('\n');
};
