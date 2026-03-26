import {
  EXTRACTION_PROMPT_VERSION,
  buildExtractionPrompt,
  JsonObject,
  LLMError,
  LLMParsedExtraction,
  LLMService,
  OfficerCategory,
  SeverityLevel,
} from '../../llm';
import { repositories } from '../../db/repositories';
import { env } from '../../config/env';
import { ApiError } from '../../utils/apiError';
import { buildProcessedFile } from '../../utils/file';
import { JobsService } from '../jobs/jobs.service';
import {
  ExtractResponse,
  ExtractRequestInput,
  HandleAsyncExtractionResult,
  HandleSyncExtractionResult,
  PersistedExtractionRecord,
  ProcessDocumentExtractionInput,
} from './extract.types';

const DEFAULT_EXTRACTION_CONFIDENCE = 'LOW';
const DEFAULT_DOCUMENT_TYPE = 'OTHER';
const DEFAULT_OFFICER_CATEGORY = 'UNKNOWN';
const DEFAULT_PROVIDER = env.LLM_PROVIDER;
const DEFAULT_MODEL = env.LLM_MODEL;

const llmService = new LLMService();
const jobsService = new JobsService();
type DocumentRepository = typeof repositories.documentRepository;
type ExtractionRepository = typeof repositories.extractionRepository;
type SessionRepository = typeof repositories.sessionRepository;

export interface ExtractServiceDependencies {
  documentRepository?: Pick<
    DocumentRepository,
    'createDocument' | 'updateDocumentStorageInfo' | 'findDocumentBySessionAndHash'
  >;
  extractionRepository?: Pick<
    ExtractionRepository,
    | 'attachJobToExtraction'
    | 'createExtraction'
    | 'getExtractionByIdOrNull'
    | 'getLatestExtractionByDocumentId'
    | 'markExtractionPending'
    | 'updateExtractionFailure'
    | 'updateExtractionSuccess'
  >;
  sessionRepository?: Pick<SessionRepository, 'createSession' | 'getSessionByIdOrNull'>;
  llmService?: Pick<LLMService, 'extractDocument'>;
  jobsService?: Pick<JobsService, 'createAsyncJob'>;
}

const getDefaultExtractDependencies = () => ({
  documentRepository: repositories.documentRepository,
  extractionRepository: repositories.extractionRepository,
  sessionRepository: repositories.sessionRepository,
});

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
};

const toNullableString = (value: unknown): string | null => {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmedValue = value.trim();

  return trimmedValue === '' ? null : trimmedValue;
};

const parseOptionalDate = (value: unknown): Date | null => {
  const parsedValue = toNullableString(value);

  if (!parsedValue) {
    return null;
  }

  const parsedDate = new Date(parsedValue);

  return Number.isNaN(parsedDate.getTime()) ? null : parsedDate;
};

const normalizeOfficerCategory = (value: unknown): OfficerCategory | null => {
  const normalized = toNullableString(value)?.toUpperCase();

  switch (normalized) {
    case 'DECK':
    case 'ENGINE':
    case 'BOTH':
    case 'OTHER':
    case 'UNKNOWN':
      return normalized;
    default:
      return null;
  }
};

const normalizeSeverityLevel = (value: unknown): SeverityLevel | null => {
  const normalized = toNullableString(value)?.toUpperCase();

  switch (normalized) {
    case 'LOW':
    case 'MEDIUM':
    case 'HIGH':
    case 'CRITICAL':
      return normalized;
    default:
      return null;
  }
};

const buildExtractedData = (parsed: LLMParsedExtraction): JsonObject => {
  if (isRecord(parsed.extractedData)) {
    return parsed.extractedData as JsonObject;
  }

  const {
    documentType: _documentType,
    officerCategory: _officerCategory,
    confidence: _confidence,
    summary: _summary,
    holderName: _holderName,
    nationality: _nationality,
    documentNumber: _documentNumber,
    issueDate: _issueDate,
    expiryDate: _expiryDate,
    highestSeverity: _highestSeverity,
    extractedData: _extractedData,
    ...dynamicFields
  } = parsed;

  return Object.fromEntries(
    Object.entries(dynamicFields).filter(
      (entry): entry is [string, Exclude<typeof entry[1], undefined>] => {
        return entry[1] !== undefined;
      }
    )
  ) as JsonObject;
};

const getStoredExtractionStatusCode = (errorCode?: string | null) => {
  if (errorCode === 'LLM_JSON_PARSE_FAIL') {
    return 422;
  }

  return 500;
};

export class ExtractService {
  constructor(private readonly dependencies: ExtractServiceDependencies = {}) {}

  private get documentStore() {
    return this.dependencies.documentRepository ?? getDefaultExtractDependencies().documentRepository;
  }

  private get extractionStore() {
    return this.dependencies.extractionRepository ?? getDefaultExtractDependencies().extractionRepository;
  }

  private get sessionStore() {
    return this.dependencies.sessionRepository ?? getDefaultExtractDependencies().sessionRepository;
  }

  private get llm() {
    return this.dependencies.llmService ?? llmService;
  }

  private get jobs() {
    return this.dependencies.jobsService ?? jobsService;
  }

  async handleSyncExtraction(input: ExtractRequestInput): Promise<HandleSyncExtractionResult> {
    if (input.mode !== 'sync') {
      throw new ApiError(400, 'Only sync mode is supported in this path.', 'UNSUPPORTED_MODE', {
        mode: input.mode,
      });
    }

    const processedFile = buildProcessedFile(input.file);
    const session = await this.resolveSession(input.sessionId);
    const existingResponse = await this.findDeduplicatedResponse(session.id, processedFile.sha256Hash);

    if (existingResponse) {
      return {
        statusCode: 200,
        deduplicated: true,
        response: existingResponse,
      };
    }

    const document = await this.documentStore.createDocument({
      sessionId: session.id,
      originalFileName: processedFile.originalFileName,
      mimeType: processedFile.mimeType,
      fileSizeBytes: processedFile.fileSizeBytes,
      sha256Hash: processedFile.sha256Hash,
      processingStatus: 'PENDING',
    });

    const extraction = await this.runExtractionPipeline({
      sessionId: session.id,
      documentId: document.id,
      processedFile,
    });

    return {
      statusCode: 200,
      deduplicated: false,
      response: this.buildResponse(session.id, document.id, extraction),
    };
  }

  async handleAsyncExtraction(input: ExtractRequestInput): Promise<HandleAsyncExtractionResult> {
    if (input.mode !== 'async') {
      throw new ApiError(400, 'Only async mode is supported in this path.', 'UNSUPPORTED_MODE', {
        mode: input.mode,
      });
    }

    const processedFile = buildProcessedFile(input.file);
    const session = await this.resolveSession(input.sessionId);
    const existingResponse = await this.findDeduplicatedResponse(session.id, processedFile.sha256Hash);

    if (existingResponse) {
      return {
        statusCode: 200,
        deduplicated: true,
        response: existingResponse,
      };
    }

    const document = await this.documentStore.createDocument({
      sessionId: session.id,
      originalFileName: processedFile.originalFileName,
      mimeType: processedFile.mimeType,
      fileSizeBytes: processedFile.fileSizeBytes,
      sha256Hash: processedFile.sha256Hash,
      processingStatus: 'PENDING',
    });

    const job = await this.jobs.createAsyncJob({
      sessionId: session.id,
      documentId: document.id,
      processedFile,
    });

    return {
      statusCode: 202,
      deduplicated: false,
      response: job,
    };
  }

  async runExtractionPipeline(input: ProcessDocumentExtractionInput) {
    await this.documentStore.updateDocumentStorageInfo(input.documentId, {
      processingStatus: 'PROCESSING',
    });

    const extraction = await this.prepareExtractionRecord(input);

    try {
      const processedFile = input.processedFile;

      if (!processedFile) {
        throw new ApiError(
          500,
          'Queued job is missing its file payload.',
          'JOB_PAYLOAD_MISSING',
          {
            documentId: input.documentId,
            jobId: input.jobId,
          }
        );
      }

      const promptContext = {
        fileName: processedFile.originalFileName,
        mimeType: processedFile.mimeType,
      };

      const llmResult = await this.llm.extractDocument({
        base64Content: processedFile.base64Content,
        mimeType: processedFile.mimeType,
        fileName: processedFile.originalFileName,
        prompt: buildExtractionPrompt(promptContext),
      });

      const persistedExtraction = await this.extractionStore.updateExtractionSuccess(extraction.id, {
        confidence: llmResult.confidence,
        documentType: toNullableString(llmResult.parsed.documentType) ?? DEFAULT_DOCUMENT_TYPE,
        officerCategory:
          normalizeOfficerCategory(llmResult.parsed.officerCategory) ?? DEFAULT_OFFICER_CATEGORY,
        highestSeverity: normalizeSeverityLevel(llmResult.parsed.highestSeverity),
        holderName: toNullableString(llmResult.parsed.holderName),
        nationality: toNullableString(llmResult.parsed.nationality),
        documentNumber: toNullableString(llmResult.parsed.documentNumber),
        issueDate: parseOptionalDate(llmResult.parsed.issueDate),
        expiryDate: parseOptionalDate(llmResult.parsed.expiryDate),
        summary: toNullableString(llmResult.parsed.summary),
        extractedDataJson: buildExtractedData(llmResult.parsed),
        rawLlmResponse: llmResult.rawResponse,
        provider: llmResult.provider,
        model: llmResult.model,
        promptVersion: EXTRACTION_PROMPT_VERSION,
        repaired: llmResult.repaired,
        retried: llmResult.retried,
      });

      await this.documentStore.updateDocumentStorageInfo(input.documentId, {
        processingStatus: 'COMPLETE',
      });

      return persistedExtraction;
    } catch (error) {
      await this.persistFailedExtraction(extraction.id, error);

      await this.documentStore.updateDocumentStorageInfo(input.documentId, {
        processingStatus: 'FAILED',
      });

      throw error;
    }
  }

  async processDocumentExtraction(input: ProcessDocumentExtractionInput) {
    return this.runExtractionPipeline(input);
  }

  private async resolveSession(sessionId?: string) {
    if (!sessionId) {
      return this.sessionStore.createSession();
    }

    const session = await this.sessionStore.getSessionByIdOrNull(sessionId);

    if (!session) {
      throw new ApiError(404, 'Session not found.', 'SESSION_NOT_FOUND', { sessionId });
    }

    return session;
  }

  private async findDeduplicatedResponse(sessionId: string, sha256Hash: string) {
    const existingDocument = await this.documentStore.findDocumentBySessionAndHash(
      sessionId,
      sha256Hash
    );

    if (!existingDocument) {
      return null;
    }

    const existingExtraction = await this.extractionStore.getLatestExtractionByDocumentId(
      existingDocument.id
    );

    if (!existingExtraction) {
      throw new ApiError(
        500,
        'Stored document is missing an extraction record.',
        'EXTRACTION_RECORD_MISSING',
        { documentId: existingDocument.id }
      );
    }

    if (existingExtraction.status === 'FAILED') {
      throw new ApiError(
        getStoredExtractionStatusCode(existingExtraction.errorCode),
        existingExtraction.errorMessage ?? 'Stored extraction previously failed.',
        existingExtraction.errorCode ?? 'INTERNAL_ERROR',
        {
          documentId: existingDocument.id,
          sessionId,
          storedFailure: true,
        }
      );
    }

    if (existingExtraction.status !== 'SUCCESS') {
      throw new ApiError(
        500,
        'Stored extraction is not ready yet.',
        'EXTRACTION_NOT_READY',
        {
          documentId: existingDocument.id,
          sessionId,
          status: existingExtraction.status,
        }
      );
    }

    return this.buildResponse(sessionId, existingDocument.id, existingExtraction);
  }

  private async prepareExtractionRecord(input: ProcessDocumentExtractionInput) {
    if (input.extractionId) {
      const existingExtraction = await this.extractionStore.getExtractionByIdOrNull(input.extractionId);

      if (existingExtraction) {
        return this.extractionStore.markExtractionPending(existingExtraction.id, {
          jobId: input.jobId ?? existingExtraction.jobId,
          promptVersion: EXTRACTION_PROMPT_VERSION,
        });
      }
    }

    return this.extractionStore.createExtraction({
      sessionId: input.sessionId,
      documentId: input.documentId,
      jobId: input.jobId,
      attemptNumber: 1,
      status: 'PENDING',
      promptVersion: EXTRACTION_PROMPT_VERSION,
    });
  }

  private async persistFailedExtraction(extractionId: string, error: unknown) {
    const errorCode = error instanceof ApiError ? error.errorCode : 'INTERNAL_ERROR';
    const errorMessage = error instanceof Error ? error.message : 'Unexpected extraction error.';
    const provider = error instanceof LLMError ? error.provider : DEFAULT_PROVIDER;
    const model = error instanceof LLMError ? error.model : DEFAULT_MODEL;
    const rawLlmResponse = error instanceof LLMError ? error.rawResponse : undefined;
    const repaired = error instanceof LLMError ? error.repaired : false;
    const retried = error instanceof LLMError ? error.retried : false;

    await this.extractionStore.updateExtractionFailure(extractionId, {
      errorCode,
      errorMessage,
      rawLlmResponse,
      provider,
      model,
      promptVersion: EXTRACTION_PROMPT_VERSION,
      repaired,
      retried,
    });
  }

  private buildResponse(
    sessionId: string,
    documentId: string,
    extraction: PersistedExtractionRecord
  ): ExtractResponse {
    return {
      sessionId,
      documentId,
      extraction: {
        documentType: extraction.documentType ?? DEFAULT_DOCUMENT_TYPE,
        officerCategory: extraction.officerCategory ?? DEFAULT_OFFICER_CATEGORY,
        confidence: extraction.confidence ?? DEFAULT_EXTRACTION_CONFIDENCE,
        extractedData: isRecord(extraction.extractedDataJson) ? extraction.extractedDataJson : {},
      },
    };
  }
}
