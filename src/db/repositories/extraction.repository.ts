import { prisma } from '../prisma/client';

type ExtractionStatus = 'PENDING' | 'SUCCESS' | 'FAILED';
type ConfidenceLevel = 'LOW' | 'MEDIUM' | 'HIGH';
type OfficerCategory = 'DECK' | 'ENGINE' | 'BOTH' | 'OTHER' | 'UNKNOWN';
type SeverityLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

type JsonValue =
  | string
  | number
  | boolean
  | null
  | { [key: string]: JsonValue }
  | JsonValue[];

interface CreateExtractionInput {
  sessionId: string;
  documentId: string;
  jobId?: string | null;
  attemptNumber?: number;
  status: ExtractionStatus;
  confidence?: ConfidenceLevel | null;
  documentType?: string | null;
  officerCategory?: OfficerCategory | null;
  highestSeverity?: SeverityLevel | null;
  holderName?: string | null;
  nationality?: string | null;
  documentNumber?: string | null;
  issueDate?: Date | null;
  expiryDate?: Date | null;
  summary?: string | null;
  extractedDataJson?: JsonValue;
  rawLlmResponse?: string | null;
  provider?: string | null;
  model?: string | null;
  promptVersion?: string | null;
  repaired?: boolean;
  retried?: boolean;
  errorCode?: string | null;
  errorMessage?: string | null;
}

type UpdateExtractionSuccessInput = Omit<
  Partial<CreateExtractionInput>,
  'sessionId' | 'documentId' | 'attemptNumber' | 'status'
>;

interface UpdateExtractionFailureInput {
  errorCode: string;
  errorMessage: string;
  rawLlmResponse?: string | null;
  provider?: string | null;
  model?: string | null;
  promptVersion?: string | null;
  repaired?: boolean;
  retried?: boolean;
}

interface MarkExtractionPendingInput {
  jobId?: string | null;
  promptVersion?: string | null;
}

const latestExtractionOrderBy = [{ attemptNumber: 'desc' }, { createdAt: 'desc' }] as const;

const createExtraction = (data: CreateExtractionInput) => {
  return prisma.extraction.create({ data });
};

const getExtractionById = (extractionId: string) => {
  return prisma.extraction.findUniqueOrThrow({
    where: { id: extractionId },
  });
};

const getExtractionByIdOrNull = (extractionId: string) => {
  return prisma.extraction.findUnique({
    where: { id: extractionId },
  });
};

const getExtractionByDocumentId = (documentId: string) => {
  return prisma.extraction.findFirst({
    where: { documentId },
    orderBy: latestExtractionOrderBy,
  });
};

const listExtractionsByDocumentId = (documentId: string) => {
  return prisma.extraction.findMany({
    where: { documentId },
    orderBy: latestExtractionOrderBy,
  });
};

const getExtractionsBySession = (sessionId: string) => {
  return prisma.extraction.findMany({
    where: { sessionId },
    orderBy: { createdAt: 'asc' },
  });
};

const getLatestExtractionByDocumentId = (documentId: string) => {
  return prisma.extraction.findFirst({
    where: { documentId },
    orderBy: latestExtractionOrderBy,
  });
};

const attachJobToExtraction = (extractionId: string, jobId: string) => {
  return prisma.extraction.update({
    where: { id: extractionId },
    data: { jobId },
  });
};

const markExtractionPending = (
  extractionId: string,
  fields: MarkExtractionPendingInput = {}
) => {
  return prisma.extraction.update({
    where: { id: extractionId },
    data: {
      status: 'PENDING',
      confidence: null,
      documentType: null,
      officerCategory: null,
      highestSeverity: null,
      holderName: null,
      nationality: null,
      documentNumber: null,
      issueDate: null,
      expiryDate: null,
      summary: null,
      extractedDataJson: null,
      rawLlmResponse: null,
      provider: null,
      model: null,
      repaired: false,
      retried: false,
      errorCode: null,
      errorMessage: null,
      ...(fields.jobId !== undefined ? { jobId: fields.jobId } : {}),
      ...(fields.promptVersion !== undefined ? { promptVersion: fields.promptVersion } : {}),
    },
  });
};

const updateExtractionSuccess = (
  extractionId: string,
  fields: UpdateExtractionSuccessInput
) => {
  return prisma.extraction.update({
    where: { id: extractionId },
    data: {
      status: 'SUCCESS',
      errorCode: null,
      errorMessage: null,
      ...fields,
    },
  });
};

const updateExtractionFailure = (
  extractionId: string,
  fields: UpdateExtractionFailureInput
) => {
  return prisma.extraction.update({
    where: { id: extractionId },
    data: {
      status: 'FAILED',
      confidence: null,
      documentType: null,
      officerCategory: null,
      highestSeverity: null,
      holderName: null,
      nationality: null,
      documentNumber: null,
      issueDate: null,
      expiryDate: null,
      summary: null,
      extractedDataJson: null,
      provider: fields.provider ?? null,
      model: fields.model ?? null,
      promptVersion: fields.promptVersion ?? null,
      repaired: fields.repaired ?? false,
      retried: fields.retried ?? false,
      errorCode: fields.errorCode,
      errorMessage: fields.errorMessage,
      ...(fields.rawLlmResponse !== undefined ? { rawLlmResponse: fields.rawLlmResponse } : {}),
    },
  });
};

const getSessionExtractions = (sessionId: string) => {
  return prisma.extraction.findMany({
    where: { sessionId },
    orderBy: { createdAt: 'asc' },
  });
};

export const extractionRepository = {
  createExtraction,
  getExtractionById,
  getExtractionByIdOrNull,
  getExtractionByDocumentId,
  listExtractionsByDocumentId,
  getExtractionsBySession,
  getLatestExtractionByDocumentId,
  attachJobToExtraction,
  markExtractionPending,
  updateExtractionSuccess,
  updateExtractionFailure,
  getSessionExtractions,
};
