import { prisma } from '../prisma/client';

type DocumentProcessingStatus = 'PENDING' | 'PROCESSING' | 'COMPLETE' | 'FAILED';

interface CreateDocumentInput {
  sessionId: string;
  originalFileName: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Hash: string;
  storageKey?: string | null;
  processingStatus?: DocumentProcessingStatus;
}

interface UpdateDocumentStorageInfoInput {
  storageKey?: string | null;
  processingStatus?: DocumentProcessingStatus;
}

const latestExtractionOrderBy = [{ attemptNumber: 'desc' }, { createdAt: 'desc' }] as const;

const createDocument = (data: CreateDocumentInput) => {
  return prisma.document.create({ data });
};

const getDocumentById = (documentId: string) => {
  return prisma.document.findUniqueOrThrow({
    where: { id: documentId },
  });
};

const getDocumentByIdOrNull = (documentId: string) => {
  return prisma.document.findUnique({
    where: { id: documentId },
  });
};

const findDocumentBySessionAndHash = (sessionId: string, sha256Hash: string) => {
  return prisma.document.findUnique({
    where: {
      sessionId_sha256Hash: {
        sessionId,
        sha256Hash,
      },
    },
  });
};

const listDocumentsBySession = (sessionId: string) => {
  return prisma.document.findMany({
    where: { sessionId },
    orderBy: { createdAt: 'asc' },
  });
};

const updateDocumentStorageInfo = (
  documentId: string,
  data: UpdateDocumentStorageInfoInput
) => {
  return prisma.document.update({
    where: { id: documentId },
    data,
  });
};

const getDocumentWithLatestExtraction = (documentId: string) => {
  return prisma.document.findUniqueOrThrow({
    where: { id: documentId },
    include: {
      extractions: {
        orderBy: latestExtractionOrderBy,
        take: 1,
      },
    },
  });
};

export const documentRepository = {
  createDocument,
  getDocumentById,
  getDocumentByIdOrNull,
  findDocumentBySessionAndHash,
  listDocumentsBySession,
  updateDocumentStorageInfo,
  getDocumentWithLatestExtraction,
};
