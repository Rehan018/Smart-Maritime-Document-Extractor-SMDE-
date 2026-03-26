import { ProcessedFile } from '../../utils/file';
import { ConfidenceLevel, JsonValue, OfficerCategory } from '../../llm';

export type ExtractMode = 'sync' | 'async';

export interface ExtractionResultDTO {
  documentType: string;
  officerCategory: string;
  confidence: ConfidenceLevel;
  extractedData: Record<string, unknown>;
}

export interface ExtractResponse {
  sessionId: string;
  documentId: string;
  extraction: ExtractionResultDTO;
}

export interface AsyncExtractionAcceptedResponse {
  jobId: string;
  sessionId: string;
}

export interface ExtractRequestInput {
  mode: ExtractMode;
  sessionId?: string;
  file?: Express.Multer.File;
}

export interface HandleSyncExtractionResult {
  statusCode: 200;
  deduplicated: boolean;
  response: ExtractResponse;
}

export type HandleAsyncExtractionResult =
  | {
      statusCode: 200;
      deduplicated: true;
      response: ExtractResponse;
    }
  | {
      statusCode: 202;
      deduplicated: false;
      response: AsyncExtractionAcceptedResponse;
    };

export interface ProcessDocumentExtractionInput {
  sessionId: string;
  documentId: string;
  processedFile?: ProcessedFile;
  extractionId?: string;
  jobId?: string;
}

export interface PersistedExtractionRecord {
  documentType: string | null;
  officerCategory: OfficerCategory | null;
  confidence: ConfidenceLevel | null;
  extractedDataJson: JsonValue | null;
}
