export type ConfidenceLevel = 'LOW' | 'MEDIUM' | 'HIGH';
export type OfficerCategory = 'DECK' | 'ENGINE' | 'BOTH' | 'OTHER' | 'UNKNOWN';
export type SeverityLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | { [key: string]: JsonValue }
  | JsonValue[];

export interface JsonObject {
  [key: string]: JsonValue;
}

export interface LLMExtractInput {
  base64Content: string;
  mimeType: string;
  fileName: string;
  prompt: string;
}

export interface LLMTextInput {
  prompt: string;
}

export interface LLMProviderOutput {
  rawResponse: string;
  provider: string;
  model: string;
}

export type LLMParsedExtraction = Record<string, unknown> & {
  documentType?: string;
  officerCategory?: string;
  confidence?: string;
  summary?: string | null;
  holderName?: string | null;
  nationality?: string | null;
  documentNumber?: string | null;
  issueDate?: string | null;
  expiryDate?: string | null;
  highestSeverity?: string | null;
  extractedData?: Record<string, unknown>;
};

export interface LLMExtractOutput extends LLMProviderOutput {
  parsed: LLMParsedExtraction;
  confidence: ConfidenceLevel;
  initialRawResponse: string;
  retryRawResponse?: string;
  finalRawResponse: string;
  repaired: boolean;
  retried: boolean;
}

export interface LLMStructuredOutput<T extends JsonObject = JsonObject> extends LLMProviderOutput {
  parsed: T;
  initialRawResponse: string;
  finalRawResponse: string;
  repaired: boolean;
}
