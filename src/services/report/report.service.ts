import { ApiError } from '../../errors';
import { SessionService } from '../session/session.service';
import { buildSessionReport, SessionReportResponse } from './report.builder';
import { repositories } from '../../db/repositories';

type SessionRepository = typeof repositories.sessionRepository;
type ValidationRepository = typeof repositories.validationRepository;

type ValidationStatus = 'OK' | 'WARN' | 'CRITICAL';
type SeverityLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
type IssueType = 'EXPIRY' | 'MISMATCH' | 'MISSING' | 'INVALID';

interface ValidationIssue {
  type: IssueType;
  severity: SeverityLevel;
  message: string;
  documentType: string | null;
}

export interface ReportServiceDependencies {
  sessionRepository?: Pick<SessionRepository, 'getSessionByIdOrNull'>;
  validationRepository?: Pick<ValidationRepository, 'getLatestValidationBySessionId'>;
  sessionService?: Pick<SessionService, 'getSessionDetails'>;
  now?: () => Date;
}



const sessionService = new SessionService();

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

const getDefaultReportDependencies = () => ({
  sessionRepository: repositories.sessionRepository,
  validationRepository: repositories.validationRepository,
});

const normalizeIssues = (value: unknown): ValidationIssue[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((issue) => {
    if (!isRecord(issue)) {
      return [];
    }

    const type = toNullableString(issue.type)?.toUpperCase();
    const severity = toNullableString(issue.severity)?.toUpperCase();
    const message = toNullableString(issue.message);
    const documentType = toNullableString(issue.documentType);

    if (!type || !severity || !message) {
      return [];
    }

    return [
      {
        type: type as IssueType,
        severity: severity as SeverityLevel,
        message,
        documentType,
      },
    ];
  });
};

const buildLatestValidationSummary = (
  validation: Awaited<ReturnType<ValidationRepository['getLatestValidationBySessionId']>>
) => {
  if (!validation || validation.status !== 'SUCCESS' || !isRecord(validation.resultJson)) {
    return null;
  }

  const overallStatus = toNullableString(validation.resultJson.overallStatus)?.toUpperCase();
  const summary = toNullableString(validation.resultJson.summary) ?? validation.summary;

  if (!overallStatus || !summary) {
    return null;
  }

  return {
    validationId: validation.id,
    status: overallStatus as ValidationStatus,
    summary,
    issues: normalizeIssues(validation.resultJson.issues),
    createdAt: validation.createdAt.toISOString(),
  };
};

export class ReportService {
  constructor(private readonly dependencies: ReportServiceDependencies = {}) {}

  private get sessionStore() {
    return this.dependencies.sessionRepository ?? getDefaultReportDependencies().sessionRepository;
  }

  private get validationStore() {
    return this.dependencies.validationRepository ?? getDefaultReportDependencies().validationRepository;
  }

  private get sessions() {
    return this.dependencies.sessionService ?? sessionService;
  }

  private get now() {
    return this.dependencies.now ?? (() => new Date());
  }

  async getSessionReport(sessionId: string): Promise<SessionReportResponse> {
    const session = await this.sessionStore.getSessionByIdOrNull(sessionId);

    if (!session) {
      throw new ApiError(404, 'Session not found.', 'SESSION_NOT_FOUND', { sessionId });
    }

    const [sessionDetails, latestValidation] = await Promise.all([
      this.sessions.getSessionDetails(session.id),
      this.validationStore.getLatestValidationBySessionId(session.id),
    ]);

    return buildSessionReport({
      session: sessionDetails,
      latestValidation: buildLatestValidationSummary(latestValidation),
      generatedAt: this.now(),
    });
  }
}
