import {
  buildValidationPrompt,
  JsonObject,
  LLMError,
  LLMParseError,
  LLMService,
  SeverityLevel,
  VALIDATION_PROMPT_VERSION,
  ValidationPromptDocument,
} from '../../llm';
import { ApiError } from '../../utils/apiError';
import { repositories } from '../../db/repositories';

type SessionRepository = typeof repositories.sessionRepository;
type ExtractionRepository = typeof repositories.extractionRepository;
type ValidationRepository = typeof repositories.validationRepository;
type SessionExtractionRecord = Awaited<ReturnType<ExtractionRepository['getSessionExtractions']>>[number];

type ValidationDecision = 'APPROVED' | 'CONDITIONAL' | 'REJECTED';
type ValidationStatus = 'OK' | 'WARN' | 'CRITICAL';
type ValidationIssueType = 'EXPIRY' | 'MISMATCH' | 'MISSING' | 'INVALID';

interface ValidationIssue {
  type: ValidationIssueType;
  severity: SeverityLevel;
  message: string;
  documentType: string | null;
}

export interface SessionValidationResult {
  validationId: string;
  sessionId: string;
  overallStatus: ValidationStatus;
  issues: ValidationIssue[];
  summary: string;
}

type ValidationResponseShape = JsonObject & {
  overallStatus?: unknown;
  issues?: unknown;
  summary?: unknown;
};

export interface ValidationServiceDependencies {
  sessionRepository?: Pick<SessionRepository, 'getSessionByIdOrNull'>;
  extractionRepository?: Pick<ExtractionRepository, 'getSessionExtractions'>;
  validationRepository?: Pick<
    ValidationRepository,
    'createValidation' | 'markValidationFailed'
  >;
  llmService?: Pick<LLMService, 'generateStructuredJson'>;
}



const VALIDATION_STATUSES = new Set<ValidationStatus>(['OK', 'WARN', 'CRITICAL']);
const VALIDATION_ISSUE_TYPES = new Set<ValidationIssueType>([
  'EXPIRY',
  'MISMATCH',
  'MISSING',
  'INVALID',
]);
const VALIDATION_SEVERITIES = new Set<SeverityLevel>(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);

const llmService = new LLMService();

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

const formatDate = (value: Date | null): string | null => {
  return value ? value.toISOString().slice(0, 10) : null;
};

const getDefaultValidationDependencies = () => ({
  sessionRepository: repositories.sessionRepository,
  extractionRepository: repositories.extractionRepository,
  validationRepository: repositories.validationRepository,
});

const buildValidationDocuments = (
  extractions: Awaited<ReturnType<ExtractionRepository['getSessionExtractions']>>
): ValidationPromptDocument[] => {
  return extractions
    .filter((extraction: SessionExtractionRecord) => extraction.status === 'SUCCESS')
    .map((extraction: SessionExtractionRecord) => ({
      documentType: extraction.documentType ?? null,
      officerCategory: extraction.officerCategory ?? null,
      holderName: extraction.holderName ?? null,
      nationality: extraction.nationality ?? null,
      documentNumber: extraction.documentNumber ?? null,
      issueDate: formatDate(extraction.issueDate),
      expiryDate: formatDate(extraction.expiryDate),
      extractedData: isRecord(extraction.extractedDataJson) ? extraction.extractedDataJson : {},
    }));
};

const normalizeIssue = (value: unknown, rawResponse: string, index: number): ValidationIssue => {
  if (!isRecord(value)) {
    throw new LLMParseError(`Validation issue at index ${index} is not a valid object.`, {
      rawResponse,
    });
  }

  const type = typeof value.type === 'string' ? value.type.trim().toUpperCase() : '';
  const severity =
    typeof value.severity === 'string' ? value.severity.trim().toUpperCase() : '';
  const message = toNullableString(value.message);
  const documentType = toNullableString(value.documentType);

  if (!VALIDATION_ISSUE_TYPES.has(type as ValidationIssueType)) {
    throw new LLMParseError(`Validation issue at index ${index} has an invalid type.`, {
      rawResponse,
    });
  }

  if (!VALIDATION_SEVERITIES.has(severity as SeverityLevel)) {
    throw new LLMParseError(`Validation issue at index ${index} has an invalid severity.`, {
      rawResponse,
    });
  }

  if (!message) {
    throw new LLMParseError(`Validation issue at index ${index} is missing a message.`, {
      rawResponse,
    });
  }

  return {
    type: type as ValidationIssueType,
    severity: severity as SeverityLevel,
    message,
    documentType,
  };
};

const normalizeValidationResult = (
  parsed: ValidationResponseShape,
  rawResponse: string
): Omit<SessionValidationResult, 'sessionId' | 'validationId'> => {
  const overallStatus =
    typeof parsed.overallStatus === 'string' ? parsed.overallStatus.trim().toUpperCase() : '';
  const summary = toNullableString(parsed.summary);

  if (!VALIDATION_STATUSES.has(overallStatus as ValidationStatus)) {
    throw new LLMParseError('Validation response is missing a valid overallStatus.', {
      rawResponse,
    });
  }

  if (!summary) {
    throw new LLMParseError('Validation response is missing a summary.', {
      rawResponse,
    });
  }

  if (parsed.issues !== undefined && !Array.isArray(parsed.issues)) {
    throw new LLMParseError('Validation response issues must be an array.', {
      rawResponse,
    });
  }

  const issues = (parsed.issues ?? []).map((issue, index) =>
    normalizeIssue(issue, rawResponse, index)
  );

  return {
    overallStatus: overallStatus as ValidationStatus,
    issues,
    summary,
  };
};

const mapStatusToDecision = (status: ValidationStatus): ValidationDecision => {
  switch (status) {
    case 'OK':
      return 'APPROVED';
    case 'WARN':
      return 'CONDITIONAL';
    case 'CRITICAL':
      return 'REJECTED';
  }
};

const getHighestSeverity = (issues: ValidationIssue[]): SeverityLevel | null => {
  const severityRank: Record<SeverityLevel, number> = {
    LOW: 1,
    MEDIUM: 2,
    HIGH: 3,
    CRITICAL: 4,
  };

  let highest: SeverityLevel | null = null;

  for (const issue of issues) {
    if (!highest || severityRank[issue.severity] > severityRank[highest]) {
      highest = issue.severity;
    }
  }

  return highest;
};

export class SessionValidationService {
  constructor(private readonly dependencies: ValidationServiceDependencies = {}) {}

  private get sessionStore() {
    return this.dependencies.sessionRepository ?? getDefaultValidationDependencies().sessionRepository;
  }

  private get extractionStore() {
    return (
      this.dependencies.extractionRepository ??
      getDefaultValidationDependencies().extractionRepository
    );
  }

  private get validationStore() {
    return (
      this.dependencies.validationRepository ??
      getDefaultValidationDependencies().validationRepository
    );
  }

  private get llm() {
    return this.dependencies.llmService ?? llmService;
  }

  async validateSession(sessionId: string): Promise<SessionValidationResult> {
    const session = await this.sessionStore.getSessionByIdOrNull(sessionId);

    if (!session) {
      throw new ApiError(404, 'Session not found.', 'SESSION_NOT_FOUND', { sessionId });
    }

    const extractions = await this.extractionStore.getSessionExtractions(session.id);

    if (extractions.length < 2) {
      throw new ApiError(
        400,
        'At least two document extractions are required for validation.',
        'INSUFFICIENT_DOCUMENTS',
        { sessionId, extractionsAvailable: extractions.length }
      );
    }

    const documents = buildValidationDocuments(extractions);

    const prompt = buildValidationPrompt({ documents });

    try {
      const llmResult = await this.llm.generateStructuredJson<ValidationResponseShape>(prompt);
      const normalized = normalizeValidationResult(llmResult.parsed, llmResult.rawResponse);
      const validation = await this.validationStore.createValidation({
        sessionId: session.id,
        status: 'SUCCESS',
        overallDecision: mapStatusToDecision(normalized.overallStatus),
        overallSeverity: getHighestSeverity(normalized.issues),
        summary: normalized.summary,
        resultJson: normalized as unknown as JsonObject,
        rawLlmResponse: llmResult.rawResponse,
        provider: llmResult.provider,
        model: llmResult.model,
      });

      return {
        validationId: validation.id,
        sessionId: session.id,
        ...normalized,
      };
    } catch (error) {
      if (error instanceof LLMError) {
        const failedValidation = await this.validationStore.createValidation({
          sessionId: session.id,
          status: 'FAILED',
          rawLlmResponse: error.rawResponse,
          provider: error.provider ?? null,
          model: error.model ?? null,
          errorCode: error.errorCode,
          errorMessage: error.message,
        });

        throw new ApiError(error.statusCode, error.message, error.errorCode, {
          sessionId,
          validationId: failedValidation.id,
        });
      }

      throw error;
    }
  }
}
