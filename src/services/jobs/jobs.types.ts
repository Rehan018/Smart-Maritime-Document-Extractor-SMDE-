import { ProcessedFile, validateFileType } from '../../utils/file';

type JsonValue =
  | string
  | number
  | boolean
  | null
  | { [key: string]: JsonValue }
  | JsonValue[];

interface JobPayloadProcessedFile extends Record<string, JsonValue> {
  originalFileName: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Hash: string;
  base64Content: string;
}

interface JobPayloadRecord extends Record<string, JsonValue> {
  processedFile: JobPayloadProcessedFile;
}

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
};

export const createJobPayload = (processedFile: ProcessedFile): JobPayloadRecord => {
  return {
    processedFile: {
      originalFileName: processedFile.originalFileName,
      mimeType: processedFile.mimeType,
      fileSizeBytes: processedFile.fileSizeBytes,
      sha256Hash: processedFile.sha256Hash,
      base64Content: processedFile.base64Content,
    },
  };
};

export const extractProcessedFileFromPayload = (payload: unknown): ProcessedFile | undefined => {
  if (!isRecord(payload)) {
    return undefined;
  }

  const processedFile = payload.processedFile;

  if (!isRecord(processedFile)) {
    return undefined;
  }

  if (
    typeof processedFile.originalFileName !== 'string' ||
    typeof processedFile.fileSizeBytes !== 'number' ||
    typeof processedFile.sha256Hash !== 'string' ||
    typeof processedFile.base64Content !== 'string' ||
    typeof processedFile.mimeType !== 'string'
  ) {
    return undefined;
  }

  try {
    return {
      originalFileName: processedFile.originalFileName,
      mimeType: validateFileType(processedFile.mimeType),
      fileSizeBytes: processedFile.fileSizeBytes,
      sha256Hash: processedFile.sha256Hash,
      base64Content: processedFile.base64Content,
    };
  } catch {
    return undefined;
  }
};
