import { EXTRACTION_PROMPT_VERSION } from '../../llm';
import { WORKER_CONFIG } from '../../config/worker.config';
import { ApiError } from '../../utils/apiError';
import { ProcessedFile } from '../../utils/file';
import { createJobPayload } from './jobs.types';
import { repositories } from '../../db/repositories';

export interface CreateAsyncJobInput {
  sessionId: string;
  documentId: string;
  processedFile: ProcessedFile;
}

export type JobStatusResponse =
  | {
      jobId: string;
      status: 'QUEUED' | 'PROCESSING';
      progress: null;
    }
  | {
      jobId: string;
      status: 'COMPLETE';
      result: {
        documentId: string;
        extraction: {
          documentType: string;
          officerCategory: string;
          confidence: 'LOW' | 'MEDIUM' | 'HIGH';
          extractedData: Record<string, unknown>;
        };
      };
    }
  | {
      jobId: string;
      status: 'FAILED';
      error: {
        code: string;
        message: string;
      };
      retryable: boolean;
    };

const DEFAULT_DOCUMENT_TYPE = 'OTHER';
const DEFAULT_OFFICER_CATEGORY = 'UNKNOWN';
const DEFAULT_CONFIDENCE = 'LOW' as const;
type DocumentRepository = typeof repositories.documentRepository;
type ExtractionRepository = typeof repositories.extractionRepository;
type JobRepository = typeof repositories.jobRepository;

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
};

export interface JobsServiceDependencies {
  documentRepository?: Pick<DocumentRepository, 'updateDocumentStorageInfo'>;
  extractionRepository?: Pick<
    ExtractionRepository,
    | 'attachJobToExtraction'
    | 'createExtraction'
    | 'getLatestExtractionByDocumentId'
    | 'updateExtractionFailure'
  >;
  jobRepository?: Pick<
    JobRepository,
    'createJob' | 'getJobByIdOrNull' | 'markJobFailed'
  >;
}

const getDefaultJobsDependencies = () => ({
  documentRepository: repositories.documentRepository,
  extractionRepository: repositories.extractionRepository,
  jobRepository: repositories.jobRepository,
});

export class JobsService {
  constructor(private readonly dependencies: JobsServiceDependencies = {}) {}

  private get documentStore() {
    return this.dependencies.documentRepository ?? getDefaultJobsDependencies().documentRepository;
  }

  private get extractionStore() {
    return this.dependencies.extractionRepository ?? getDefaultJobsDependencies().extractionRepository;
  }

  private get jobStore() {
    return this.dependencies.jobRepository ?? getDefaultJobsDependencies().jobRepository;
  }

  async createAsyncJob(input: CreateAsyncJobInput) {
    const extraction = await this.extractionStore.createExtraction({
      sessionId: input.sessionId,
      documentId: input.documentId,
      status: 'PENDING',
      promptVersion: EXTRACTION_PROMPT_VERSION,
    });

    let jobId: string | null = null;

    try {
      const job = await this.jobStore.createJob({
        sessionId: input.sessionId,
        documentId: input.documentId,
        status: 'QUEUED',
        attempts: 0,
        retryable: false,
        maxAttempts: WORKER_CONFIG.maxAttempts,
        payloadJson: createJobPayload(input.processedFile),
      });
      jobId = job.id;

      await this.extractionStore.attachJobToExtraction(extraction.id, job.id);

      return {
        jobId: job.id,
        sessionId: input.sessionId,
      };
    } catch (error) {
      const errorCode = error instanceof ApiError ? error.errorCode : 'INTERNAL_ERROR';
      const errorMessage = error instanceof Error ? error.message : 'Unexpected async job setup error.';

      await this.extractionStore.updateExtractionFailure(extraction.id, {
        errorCode,
        errorMessage,
        promptVersion: EXTRACTION_PROMPT_VERSION,
      });
      await this.documentStore.updateDocumentStorageInfo(input.documentId, {
        processingStatus: 'FAILED',
      });

      if (jobId) {
        await this.jobStore.markJobFailed(jobId, errorCode, errorMessage, false);
      }

      throw error;
    }
  }

  async getJobStatus(jobId: string): Promise<JobStatusResponse> {
    const job = await this.jobStore.getJobByIdOrNull(jobId);

    if (!job) {
      throw new ApiError(404, 'Job not found.', 'JOB_NOT_FOUND', { jobId });
    }

    if (job.status === 'QUEUED' || job.status === 'PROCESSING') {
      return {
        jobId: job.id,
        status: job.status,
        progress: null,
      };
    }

    if (job.status === 'FAILED') {
      return {
        jobId: job.id,
        status: 'FAILED',
        error: {
          code: job.errorCode ?? 'INTERNAL_ERROR',
          message: job.errorMessage ?? 'Job failed.',
        },
        retryable: job.retryable,
      };
    }

    const extraction = await this.extractionStore.getLatestExtractionByDocumentId(job.documentId);

    if (!extraction || extraction.status !== 'SUCCESS') {
      throw new ApiError(500, 'Completed job is missing its extraction result.', 'JOB_RESULT_MISSING', {
        jobId,
        documentId: job.documentId,
      });
    }

    return {
      jobId: job.id,
      status: 'COMPLETE',
      result: {
        documentId: job.documentId,
        extraction: {
          documentType: extraction.documentType ?? DEFAULT_DOCUMENT_TYPE,
          officerCategory: extraction.officerCategory ?? DEFAULT_OFFICER_CATEGORY,
          confidence: extraction.confidence ?? DEFAULT_CONFIDENCE,
          extractedData: isRecord(extraction.extractedDataJson) ? extraction.extractedDataJson : {},
        },
      },
    };
  }
}
