import assert from 'node:assert/strict';
import test from 'node:test';

import { LLMParseError, LLMTimeoutError } from '../../../src/errors/llm.errors';
import {
  processNextQueuedJob,
  recoverStaleJobs,
} from '../../../src/services/jobs/jobs.processor';
import { ProcessedFile } from '../../../src/utils/file';

const processedFile: ProcessedFile = {
  originalFileName: 'sample.pdf',
  mimeType: 'application/pdf',
  fileSizeBytes: 1024,
  sha256Hash: 'abc123',
  base64Content: 'ZmFrZQ==',
};

const buildClaimedJob = (
  overrides: Record<string, unknown> = {}
): {
  id: string;
  sessionId: string;
  documentId: string;
  attempts: number;
  maxAttempts: number;
  payloadJson: unknown;
  extraction: { id: string } | null;
} => {
  return {
    id: 'job-1',
    sessionId: 'session-1',
    documentId: 'document-1',
    attempts: 1,
    maxAttempts: 2,
    payloadJson: {
      processedFile,
    },
    extraction: { id: 'ext-1' },
    ...overrides,
  };
};

test('processNextQueuedJob completes the next queued job', async () => {
  const calls: string[] = [];
  let pipelineInput: Record<string, unknown> | null = null;

  const result = await processNextQueuedJob({
    documentRepository: {
      updateDocumentStorageInfo: async () => {
        throw new Error('document updates are not expected on the success path');
      },
    },
    extractionRepository: {
      updateExtractionFailure: async () => {
        throw new Error('extraction failure updates are not expected on the success path');
      },
    },
    jobRepository: {
      claimNextQueuedJob: async () => buildClaimedJob(),
      listStaleProcessingJobs: async () => [],
      markJobComplete: async () => {
        calls.push('job:complete');
      },
      markJobFailed: async () => {
        throw new Error('markJobFailed should not run on the success path');
      },
      requeueJob: async () => {
        throw new Error('requeueJob should not run on the success path');
      },
      touchJobHeartbeat: async () => {
        calls.push('job:heartbeat');
        return { count: 1 };
      },
    },
    extractService: {
      runExtractionPipeline: async (input) => {
        pipelineInput = input as unknown as Record<string, unknown>;
      },
    },
  });

  assert.deepEqual(result, {
    jobId: 'job-1',
    status: 'COMPLETE',
  });
  assert.equal(pipelineInput?.jobId, 'job-1');
  assert.deepEqual(pipelineInput?.processedFile, processedFile);
  assert.deepEqual(calls, ['job:complete']);
});

test('processNextQueuedJob requeues retryable failures', async () => {
  const calls: string[] = [];
  let requeuePayload: Record<string, unknown> | null = null;
  let documentStatus: string | null = null;

  const result = await processNextQueuedJob({
    documentRepository: {
      updateDocumentStorageInfo: async (_documentId, data) => {
        documentStatus = data.processingStatus;
        calls.push(`document:${data.processingStatus}`);
        return {} as never;
      },
    },
    extractionRepository: {
      updateExtractionFailure: async () => {
        throw new Error('extraction failure updates should not run for retryable errors');
      },
    },
    jobRepository: {
      claimNextQueuedJob: async () => buildClaimedJob(),
      listStaleProcessingJobs: async () => [],
      markJobComplete: async () => {
        throw new Error('markJobComplete should not run on the retry path');
      },
      markJobFailed: async () => {
        throw new Error('markJobFailed should not run on the retry path');
      },
      requeueJob: async (jobId, errorCode, errorMessage, retryable) => {
        requeuePayload = { jobId, errorCode, errorMessage, retryable };
        calls.push('job:requeue');
      },
      touchJobHeartbeat: async () => ({ count: 1 }),
    },
    extractService: {
      runExtractionPipeline: async () => {
        throw new LLMTimeoutError('Timed out.');
      },
    },
  });

  assert.deepEqual(result, {
    jobId: 'job-1',
    status: 'QUEUED',
  });
  assert.deepEqual(requeuePayload, {
    jobId: 'job-1',
    errorCode: 'LLM_TIMEOUT',
    errorMessage: 'Timed out.',
    retryable: true,
  });
  assert.equal(documentStatus, 'PENDING');
  assert.deepEqual(calls, ['job:requeue', 'document:PENDING']);
});

test('processNextQueuedJob fails jobs once max attempts are exhausted', async () => {
  let failedJobPayload: Record<string, unknown> | null = null;
  let failedExtractionPayload: Record<string, unknown> | null = null;
  let documentStatus: string | null = null;

  const result = await processNextQueuedJob({
    documentRepository: {
      updateDocumentStorageInfo: async (_documentId, data) => {
        documentStatus = data.processingStatus;
        return {} as never;
      },
    },
    extractionRepository: {
      updateExtractionFailure: async (_extractionId, data) => {
        failedExtractionPayload = data as unknown as Record<string, unknown>;
        return {} as never;
      },
    },
    jobRepository: {
      claimNextQueuedJob: async () => buildClaimedJob({ attempts: 2 }),
      listStaleProcessingJobs: async () => [],
      markJobComplete: async () => {
        throw new Error('markJobComplete should not run on a failed job');
      },
      markJobFailed: async (jobId, errorCode, errorMessage, retryable) => {
        failedJobPayload = { jobId, errorCode, errorMessage, retryable };
      },
      requeueJob: async () => {
        throw new Error('requeueJob should not run once max attempts are exhausted');
      },
      touchJobHeartbeat: async () => ({ count: 1 }),
    },
    extractService: {
      runExtractionPipeline: async () => {
        throw new LLMTimeoutError('Timed out.');
      },
    },
  });

  assert.deepEqual(result, {
    jobId: 'job-1',
    status: 'FAILED',
  });
  assert.deepEqual(failedJobPayload, {
    jobId: 'job-1',
    errorCode: 'LLM_TIMEOUT',
    errorMessage: 'Timed out.',
    retryable: false,
  });
  assert.equal(documentStatus, 'FAILED');
  assert.deepEqual(failedExtractionPayload, {
    errorCode: 'LLM_TIMEOUT',
    errorMessage: 'Timed out.',
  });
});

test('processNextQueuedJob does not retry parse failures', async () => {
  let failedJobPayload: Record<string, unknown> | null = null;

  const result = await processNextQueuedJob({
    documentRepository: {
      updateDocumentStorageInfo: async () => {
        return {} as never;
      },
    },
    extractionRepository: {
      updateExtractionFailure: async () => {
        return {} as never;
      },
    },
    jobRepository: {
      claimNextQueuedJob: async () => buildClaimedJob(),
      listStaleProcessingJobs: async () => [],
      markJobComplete: async () => {
        throw new Error('markJobComplete should not run on a parse failure');
      },
      markJobFailed: async (jobId, errorCode, errorMessage, retryable) => {
        failedJobPayload = { jobId, errorCode, errorMessage, retryable };
      },
      requeueJob: async () => {
        throw new Error('requeueJob should not run on a parse failure');
      },
      touchJobHeartbeat: async () => ({ count: 1 }),
    },
    extractService: {
      runExtractionPipeline: async () => {
        throw new LLMParseError('Failed to parse JSON.');
      },
    },
  });

  assert.deepEqual(result, {
    jobId: 'job-1',
    status: 'FAILED',
  });
  assert.deepEqual(failedJobPayload, {
    jobId: 'job-1',
    errorCode: 'LLM_JSON_PARSE_FAIL',
    errorMessage: 'Failed to parse JSON.',
    retryable: false,
  });
});

test('recoverStaleJobs requeues stale work and fails exhausted jobs', async () => {
  const requeuedJobs: string[] = [];
  const failedJobs: string[] = [];
  const documentStatuses: Array<{ jobId: string; status: string }> = [];
  const failedExtractions: Array<{ extractionId: string; errorCode: string }> = [];

  const result = await recoverStaleJobs(
    {
      documentRepository: {
        updateDocumentStorageInfo: async (documentId, data) => {
          documentStatuses.push({ jobId: documentId, status: data.processingStatus });
          return {} as never;
        },
      },
      extractionRepository: {
        updateExtractionFailure: async (extractionId, data) => {
          failedExtractions.push({
            extractionId,
            errorCode: data.errorCode,
          });
          return {} as never;
        },
      },
      jobRepository: {
        claimNextQueuedJob: async () => null,
        listStaleProcessingJobs: async () => [
          buildClaimedJob({ id: 'job-requeue', documentId: 'document-requeue', attempts: 1 }),
          buildClaimedJob({
            id: 'job-fail',
            documentId: 'document-fail',
            attempts: 2,
            extraction: { id: 'ext-fail' },
          }),
        ],
        markJobComplete: async () => {
          throw new Error('markJobComplete should not run during stale recovery');
        },
        markJobFailed: async (jobId) => {
          failedJobs.push(jobId);
        },
        requeueJob: async (jobId) => {
          requeuedJobs.push(jobId);
        },
        touchJobHeartbeat: async () => ({ count: 1 }),
      },
    },
    new Date('2026-03-25T12:00:00.000Z')
  );

  assert.deepEqual(result, {
    requeued: 1,
    failed: 1,
  });
  assert.deepEqual(requeuedJobs, ['job-requeue']);
  assert.deepEqual(failedJobs, ['job-fail']);
  assert.deepEqual(documentStatuses, [
    { jobId: 'document-requeue', status: 'PENDING' },
    { jobId: 'document-fail', status: 'FAILED' },
  ]);
  assert.deepEqual(failedExtractions, [
    {
      extractionId: 'ext-fail',
      errorCode: 'JOB_MAX_ATTEMPTS_EXCEEDED',
    },
  ]);
});
