import { WORKER_CONFIG } from '../../config/worker.config';
import { logger } from '../../config/logger';
import { LLMParseError, LLMProviderError, LLMTimeoutError } from '../../errors/llm.errors';
import { ApiError } from '../../utils/apiError';
import { ExtractService } from '../extract';
import { extractProcessedFileFromPayload } from './jobs.types';
import { repositories } from '../../db/repositories';

type DocumentRepository = typeof repositories.documentRepository;
type ExtractionRepository = typeof repositories.extractionRepository;
type JobRepository = typeof repositories.jobRepository;

interface ClaimedJobRecord {
  id: string;
  sessionId: string;
  documentId: string;
  attempts: number;
  maxAttempts: number;
  payloadJson: unknown;
  extraction: {
    id: string;
  } | null;
}

const extractService = new ExtractService();

export interface JobsProcessorDependencies {
  documentRepository?: Pick<DocumentRepository, 'updateDocumentStorageInfo'>;
  extractionRepository?: Pick<ExtractionRepository, 'updateExtractionFailure'>;
  jobRepository?: Pick<
    JobRepository,
    | 'claimNextQueuedJob'
    | 'listStaleProcessingJobs'
    | 'markJobComplete'
    | 'markJobFailed'
    | 'requeueJob'
    | 'touchJobHeartbeat'
  >;
  extractService?: Pick<ExtractService, 'runExtractionPipeline'>;
}

const getDefaultProcessorDependencies = () => ({
  documentRepository: repositories.documentRepository,
  extractionRepository: repositories.extractionRepository,
  jobRepository: repositories.jobRepository,
});

const isRetryableError = (error: unknown) => {
  if (error instanceof LLMTimeoutError) {
    return true;
  }

  if (error instanceof LLMParseError) {
    return false;
  }

  if (error instanceof LLMProviderError) {
    return !['LLM_UNSUPPORTED_INPUT', 'LLM_JSON_PARSE_FAIL'].includes(error.errorCode);
  }

  if (error instanceof ApiError) {
    return error.errorCode === 'LLM_TIMEOUT';
  }

  return false;
};

const getErrorCode = (error: unknown) => {
  return error instanceof ApiError ? error.errorCode : 'INTERNAL_ERROR';
};

const getErrorMessage = (error: unknown) => {
  return error instanceof Error ? error.message : 'Unexpected job processing error.';
};

const withHeartbeat = async (
  jobId: string,
  jobStore: NonNullable<JobsProcessorDependencies['jobRepository']>,
  task: () => Promise<void>
) => {
  const timer = setInterval(() => {
    void jobStore.touchJobHeartbeat(jobId).catch((error: unknown) => {
      logger.warn({ err: error, jobId }, 'Failed to update job heartbeat');
    });
  }, WORKER_CONFIG.heartbeatIntervalMs);

  try {
    await task();
  } finally {
    clearInterval(timer);
  }
};

const processClaimedJob = async (
  job: ClaimedJobRecord,
  dependencies: JobsProcessorDependencies = {}
) => {
  const documentStore =
    dependencies.documentRepository ?? getDefaultProcessorDependencies().documentRepository;
  const extractionStore =
    dependencies.extractionRepository ?? getDefaultProcessorDependencies().extractionRepository;
  const jobStore = dependencies.jobRepository ?? getDefaultProcessorDependencies().jobRepository;
  const extractionRunner = dependencies.extractService ?? extractService;
  const processedFile = extractProcessedFileFromPayload(job.payloadJson);

  try {
    await withHeartbeat(job.id, jobStore, async () => {
      await extractionRunner.runExtractionPipeline({
        sessionId: job.sessionId,
        documentId: job.documentId,
        extractionId: job.extraction?.id,
        processedFile,
        jobId: job.id,
      });
    });

    await jobStore.markJobComplete(job.id);
    logger.info({ jobId: job.id, documentId: job.documentId }, 'Job completed');

    return {
      jobId: job.id,
      status: 'COMPLETE' as const,
    };
  } catch (error) {
    const errorCode = getErrorCode(error);
    const errorMessage = getErrorMessage(error);
    const shouldRetry = isRetryableError(error) && job.attempts < job.maxAttempts;

    if (shouldRetry) {
      await jobStore.requeueJob(job.id, errorCode, errorMessage, true);
      await documentStore.updateDocumentStorageInfo(job.documentId, {
        processingStatus: 'PENDING',
      });
      logger.warn(
        {
          jobId: job.id,
          attempts: job.attempts,
          maxAttempts: job.maxAttempts,
          errorCode,
        },
        'Job failed and was re-queued'
      );

      return {
        jobId: job.id,
        status: 'QUEUED' as const,
      };
    }

    await jobStore.markJobFailed(job.id, errorCode, errorMessage, false);
    await documentStore.updateDocumentStorageInfo(job.documentId, {
      processingStatus: 'FAILED',
    });

    if (job.extraction) {
      await extractionStore.updateExtractionFailure(job.extraction.id, {
        errorCode,
        errorMessage,
      });
    }

    logger.error({ jobId: job.id, err: error }, 'Job failed');

    return {
      jobId: job.id,
      status: 'FAILED' as const,
    };
  }
};

export const recoverStaleJobs = async (
  dependencies: JobsProcessorDependencies = {},
  now: Date = new Date()
) => {
  const documentStore =
    dependencies.documentRepository ?? getDefaultProcessorDependencies().documentRepository;
  const extractionStore =
    dependencies.extractionRepository ?? getDefaultProcessorDependencies().extractionRepository;
  const jobStore = dependencies.jobRepository ?? getDefaultProcessorDependencies().jobRepository;
  const staleBefore = new Date(now.getTime() - WORKER_CONFIG.staleJobThresholdMs);
  const staleJobs = await jobStore.listStaleProcessingJobs(staleBefore);
  let requeued = 0;
  let failed = 0;

  for (const job of staleJobs) {
    if (job.attempts < job.maxAttempts) {
      await jobStore.requeueJob(
        job.id,
        'JOB_STALE_RECOVERED',
        'Worker recovered a stale processing job.',
        true
      );
      await documentStore.updateDocumentStorageInfo(job.documentId, {
        processingStatus: 'PENDING',
      });
      requeued += 1;
      continue;
    }

    await jobStore.markJobFailed(
      job.id,
      'JOB_MAX_ATTEMPTS_EXCEEDED',
      'Job exceeded max attempts after stale worker recovery.',
      false,
      now
    );
    await documentStore.updateDocumentStorageInfo(job.documentId, {
      processingStatus: 'FAILED',
    });

    if (job.extraction) {
      await extractionStore.updateExtractionFailure(job.extraction.id, {
        errorCode: 'JOB_MAX_ATTEMPTS_EXCEEDED',
        errorMessage: 'Job exceeded max attempts after stale worker recovery.',
      });
    }

    failed += 1;
  }

  return {
    requeued,
    failed,
  };
};

export const processNextQueuedJob = async (
  dependencies: JobsProcessorDependencies = {}
) => {
  const jobStore = dependencies.jobRepository ?? getDefaultProcessorDependencies().jobRepository;
  const claimedJob = (await jobStore.claimNextQueuedJob()) as ClaimedJobRecord | null;

  if (!claimedJob) {
    return null;
  }

  return processClaimedJob(claimedJob, dependencies);
};
