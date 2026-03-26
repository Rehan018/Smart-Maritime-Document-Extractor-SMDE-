import { SessionDetailsResponse } from '../session/session.service';

type ValidationStatus = 'OK' | 'WARN' | 'CRITICAL';
type SeverityLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
type IssueType = 'EXPIRY' | 'MISMATCH' | 'MISSING' | 'INVALID';

interface ValidationIssue {
  type: IssueType;
  severity: SeverityLevel;
  message: string;
  documentType: string | null;
}

interface ValidationSummary {
  validationId: string;
  status: ValidationStatus;
  summary: string;
  issues: ValidationIssue[];
  createdAt: string;
}

export interface SessionReportResponse {
  sessionId: string;
  generatedAt: string;
  overallStatus: ValidationStatus;
  summary: string;
  documents: Array<{
    documentId: string;
    fileName: string;
    status: 'SUCCESS' | 'FAILED' | 'PENDING';
    documentType: string | null;
    confidence: 'LOW' | 'MEDIUM' | 'HIGH' | null;
    expiryDate: string | null;
  }>;
  issues: ValidationIssue[];
  validation: {
    validationId: string;
    createdAt: string;
  } | null;
}

interface BuildSessionReportInput {
  session: SessionDetailsResponse;
  latestValidation: ValidationSummary | null;
  generatedAt: Date;
}

const getFallbackSummary = (overallStatus: ValidationStatus) => {
  switch (overallStatus) {
    case 'CRITICAL':
      return 'The session has critical document issues and needs review.';
    case 'WARN':
      return 'The session has warnings that should be reviewed before approval.';
    case 'OK':
      return 'The session documents appear consistent based on stored extraction data.';
  }
};

export const buildSessionReport = ({
  session,
  latestValidation,
  generatedAt,
}: BuildSessionReportInput): SessionReportResponse => {
  const overallStatus = latestValidation?.status ?? session.overallHealth;

  return {
    sessionId: session.sessionId,
    generatedAt: generatedAt.toISOString(),
    overallStatus,
    summary: latestValidation?.summary ?? getFallbackSummary(overallStatus),
    documents: session.documents.map((document) => ({
      documentId: document.documentId,
      fileName: document.fileName,
      status: document.extraction.status,
      documentType: document.extraction.documentType,
      confidence: document.extraction.confidence,
      expiryDate:
        typeof document.extraction.extractedData.expiryDate === 'string'
          ? document.extraction.extractedData.expiryDate
          : null,
    })),
    issues: latestValidation?.issues ?? [],
    validation: latestValidation
      ? {
          validationId: latestValidation.validationId,
          createdAt: latestValidation.createdAt,
        }
      : null,
  };
};
