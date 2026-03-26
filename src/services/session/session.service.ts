import { ApiError } from '../../utils/apiError';
import { repositories } from '../../db/repositories';

type SessionRepository = typeof repositories.sessionRepository;
type DocumentRepository = typeof repositories.documentRepository;
type ExtractionRepository = typeof repositories.extractionRepository;
type DocumentRecord = Awaited<ReturnType<DocumentRepository['listDocumentsBySession']>>[number];

type ExtractionStatus = 'PENDING' | 'SUCCESS' | 'FAILED';
type ConfidenceLevel = 'LOW' | 'MEDIUM' | 'HIGH';
type OfficerCategory = 'DECK' | 'ENGINE' | 'BOTH' | 'OTHER' | 'UNKNOWN';
type OverallHealth = 'OK' | 'WARN' | 'CRITICAL';

interface ExtractionErrorSummary {
  code: string;
  message: string;
}

interface DocumentExtractionSummary {
  status: ExtractionStatus;
  documentType: string | null;
  officerCategory: OfficerCategory | null;
  confidence: ConfidenceLevel | null;
  extractedData: Record<string, unknown>;
  error: ExtractionErrorSummary | null;
}

interface SessionDocumentSummary {
  documentId: string;
  fileName: string;
  mimeType: string;
  uploadedAt: string;
  extraction: DocumentExtractionSummary;
}

export interface SessionDetailsResponse {
  sessionId: string;
  documents: SessionDocumentSummary[];
  overallHealth: OverallHealth;
}

interface SessionHealthSignal {
  critical: boolean;
  warn: boolean;
}

export interface SessionServiceDependencies {
  sessionRepository?: Pick<SessionRepository, 'getSessionByIdOrNull'>;
  documentRepository?: Pick<DocumentRepository, 'listDocumentsBySession'>;
  extractionRepository?: Pick<ExtractionRepository, 'getLatestExtractionByDocumentId'>;
  now?: () => Date;
}



const WARNING_WINDOW_DAYS = 90;
const DEFAULT_EXTRACTION_DATA: Record<string, unknown> = {};

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
};

const getDefaultSessionDependencies = () => ({
  sessionRepository: repositories.sessionRepository,
  documentRepository: repositories.documentRepository,
  extractionRepository: repositories.extractionRepository,
});

const getExpirySignal = (expiryDate: Date | null | undefined, now: Date): SessionHealthSignal => {
  if (!expiryDate) {
    return { critical: false, warn: false };
  }

  if (expiryDate.getTime() <= now.getTime()) {
    return { critical: true, warn: false };
  }

  const warningThreshold = new Date(now.getTime() + WARNING_WINDOW_DAYS * 24 * 60 * 60 * 1000);

  return {
    critical: false,
    warn: expiryDate.getTime() <= warningThreshold.getTime(),
  };
};

const buildExtractionSummary = (
  extraction: Awaited<ReturnType<ExtractionRepository['getLatestExtractionByDocumentId']>>
): DocumentExtractionSummary => {
  if (!extraction) {
    return {
      status: 'PENDING',
      documentType: null,
      officerCategory: null,
      confidence: null,
      extractedData: DEFAULT_EXTRACTION_DATA,
      error: null,
    };
  }

  return {
    status: extraction.status,
    documentType: extraction.documentType,
    officerCategory: extraction.officerCategory,
    confidence: extraction.confidence,
    extractedData: isRecord(extraction.extractedDataJson) ? extraction.extractedDataJson : {},
    error:
      extraction.status === 'FAILED'
        ? {
            code: extraction.errorCode ?? 'INTERNAL_ERROR',
            message: extraction.errorMessage ?? 'Extraction failed.',
          }
        : null,
  };
};

const calculateHealthSignal = (
  extraction: Awaited<ReturnType<ExtractionRepository['getLatestExtractionByDocumentId']>>,
  now: Date
): SessionHealthSignal => {
  if (!extraction) {
    return { critical: false, warn: true };
  }

  if (extraction.status === 'FAILED') {
    return { critical: true, warn: false };
  }

  if (extraction.status === 'PENDING') {
    return { critical: false, warn: true };
  }

  const expirySignal = getExpirySignal(extraction.expiryDate, now);

  if (expirySignal.critical) {
    return expirySignal;
  }

  return {
    critical: false,
    warn: expirySignal.warn || extraction.confidence === 'LOW',
  };
};

const deriveOverallHealth = (signals: SessionHealthSignal[]): OverallHealth => {
  if (signals.some((signal) => signal.critical)) {
    return 'CRITICAL';
  }

  if (signals.some((signal) => signal.warn)) {
    return 'WARN';
  }

  return 'OK';
};

export class SessionService {
  constructor(private readonly dependencies: SessionServiceDependencies = {}) {}

  private get sessionStore() {
    return this.dependencies.sessionRepository ?? getDefaultSessionDependencies().sessionRepository;
  }

  private get documentStore() {
    return this.dependencies.documentRepository ?? getDefaultSessionDependencies().documentRepository;
  }

  private get extractionStore() {
    return (
      this.dependencies.extractionRepository ?? getDefaultSessionDependencies().extractionRepository
    );
  }

  private get now() {
    return this.dependencies.now ?? (() => new Date());
  }

  async getSessionDetails(sessionId: string): Promise<SessionDetailsResponse> {
    const session = await this.sessionStore.getSessionByIdOrNull(sessionId);

    if (!session) {
      throw new ApiError(404, 'Session not found.', 'SESSION_NOT_FOUND', { sessionId });
    }

    const documents = await this.documentStore.listDocumentsBySession(session.id);
    const now = this.now();

    const summaries = await Promise.all(
      documents.map(async (document: DocumentRecord) => {
        const extraction = await this.extractionStore.getLatestExtractionByDocumentId(document.id);

        return {
          document: {
            documentId: document.id,
            fileName: document.originalFileName,
            mimeType: document.mimeType,
            uploadedAt: document.createdAt.toISOString(),
            extraction: buildExtractionSummary(extraction),
          },
          healthSignal: calculateHealthSignal(extraction, now),
        };
      })
    );

    return {
      sessionId: session.id,
      documents: summaries.map((summary) => summary.document),
      overallHealth: deriveOverallHealth(summaries.map((summary) => summary.healthSignal)),
    };
  }
}
