import assert from 'node:assert/strict';
import test from 'node:test';

import {
  JobsService,
  JobsServiceDependencies,
} from '../../../src/services/jobs/jobs.service';
import { ApiError } from '../../../src/utils/apiError';
import { ProcessedFile } from '../../../src/utils/file';

const processedFile: ProcessedFile = {
  originalFileName: 'sample.pdf',
  mimeType: 'application/pdf',
  fileSizeBytes: 1024,
  sha256Hash: 'abc123',
  base64Content: 'ZmFrZQ==',
};

const buildExtractionRecord = (overrides: Record<string, unknown> = {}) => {
  return {
    id: 'ext-1',
    sessionId: 'session-1',
    documentId: 'document-1',
    jobId: null,
    attemptNumber: 1,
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
    promptVersion: 'phase-12-v1',
    repaired: false,
    retried: false,
    errorCode: null,
    errorMessage: null,
    createdAt: new Date('2026-03-25T00:00:00.000Z'),
    updatedAt: new Date('2026-03-25T00:00:00.000Z'),
    ...overrides,
  };
};

const buildJobRecord = (overrides: Record<string, unknown> = {}) => {
  return {
    id: 'job-1',
    sessionId: 'session-1',
    documentId: 'document-1',
    status: 'QUEUED',
    retryable: false,
    attempts: 0,
    maxAttempts: 2,
    payloadJson: {
      processedFile,
    },
    errorCode: null,
    errorMessage: null,
    startedAt: null,
    lastHeartbeatAt: null,
    completedAt: null,
    createdAt: new Date('2026-03-25T00:00:00.000Z'),
    updatedAt: new Date('2026-03-25T00:00:00.000Z'),
    ...overrides,
  };
};

test('creates a pending extraction before enqueueing an async job', async () => {
  const events: string[] = [];
  let createdJobPayload: Record<string, unknown> | null = null;
  const jobsService = new JobsService({
    extractionRepository: {
      createExtraction: async () => {
        events.push('extraction:create');
        return buildExtractionRecord();
      },
      attachJobToExtraction: async () => {
        events.push('extraction:attachJob');
        return buildExtractionRecord({ jobId: 'job-1' });
      },
      updateExtractionFailure: async () => buildExtractionRecord({ status: 'FAILED' }),
      getLatestExtractionByDocumentId: async () => null,
    },
    jobRepository: {
      createJob: async (data) => {
        events.push('job:create');
        createdJobPayload = data as unknown as Record<string, unknown>;
        return buildJobRecord({
          payloadJson: data.payloadJson,
        });
      },
      getJobByIdOrNull: async () => null,
      markJobFailed: async () => {
        throw new Error('markJobFailed should not be called in this test.');
      },
    },
    documentRepository: {
      updateDocumentStorageInfo: async () => {
        throw new Error('document failure update should not run in this test.');
      },
    },
  } satisfies JobsServiceDependencies);

  const result = await jobsService.createAsyncJob({
    sessionId: 'session-1',
    documentId: 'document-1',
    processedFile,
  });

  assert.deepEqual(events, ['extraction:create', 'job:create', 'extraction:attachJob']);
  assert.equal(result.jobId, 'job-1');
  assert.equal(createdJobPayload?.attempts, 0);
  assert.equal(createdJobPayload?.maxAttempts, 2);
  assert.equal(createdJobPayload?.retryable, false);
  assert.deepEqual(createdJobPayload?.payloadJson, {
    processedFile,
  });
});

test('marks the extraction failed if async job setup breaks', async () => {
  let failurePayload: Record<string, unknown> | null = null;
  let documentStatus: string | null = null;
  const jobsService = new JobsService({
    extractionRepository: {
      createExtraction: async () => buildExtractionRecord(),
      attachJobToExtraction: async () => buildExtractionRecord(),
      updateExtractionFailure: async (_extractionId, data) => {
        failurePayload = data as unknown as Record<string, unknown>;
        return buildExtractionRecord({ status: 'FAILED', ...data });
      },
      getLatestExtractionByDocumentId: async () => null,
    },
    jobRepository: {
      createJob: async () => {
        throw new Error('Job insert failed.');
      },
      getJobByIdOrNull: async () => null,
      markJobFailed: async () => {
        throw new Error('markJobFailed should not be called when no job was created.');
      },
    },
    documentRepository: {
      updateDocumentStorageInfo: async (_documentId, data) => {
        documentStatus = data.processingStatus;
        return {
          id: 'document-1',
          sessionId: 'session-1',
          originalFileName: 'sample.pdf',
          mimeType: 'application/pdf',
          fileSizeBytes: 1024,
          sha256Hash: 'abc123',
          storageKey: null,
          processingStatus: data.processingStatus,
          createdAt: new Date('2026-03-25T00:00:00.000Z'),
          updatedAt: new Date('2026-03-25T00:00:00.000Z'),
        };
      },
    },
  } satisfies JobsServiceDependencies);

  await assert.rejects(
    () =>
      jobsService.createAsyncJob({
        sessionId: 'session-1',
        documentId: 'document-1',
        processedFile,
      }),
    /Job insert failed/
  );

  assert.equal(failurePayload?.errorCode, 'INTERNAL_ERROR');
  assert.equal(documentStatus, 'FAILED');
});

test('getJobStatus returns queued jobs with a minimal polling payload', async () => {
  const jobsService = new JobsService({
    extractionRepository: {
      attachJobToExtraction: async () => buildExtractionRecord(),
      createExtraction: async () => buildExtractionRecord(),
      getLatestExtractionByDocumentId: async () => {
        throw new Error('Extraction lookup should not run for queued jobs.');
      },
      updateExtractionFailure: async () => buildExtractionRecord({ status: 'FAILED' }),
    },
    jobRepository: {
      createJob: async () => buildJobRecord(),
      getJobByIdOrNull: async () => buildJobRecord(),
      markJobFailed: async () => buildJobRecord({ status: 'FAILED' }),
    },
    documentRepository: {
      updateDocumentStorageInfo: async () => {
        throw new Error('Document updates are not expected in polling.');
      },
    },
  } satisfies JobsServiceDependencies);

  const result = await jobsService.getJobStatus('job-1');

  assert.deepEqual(result, {
    jobId: 'job-1',
    status: 'QUEUED',
    progress: null,
  });
});

test('getJobStatus returns processing jobs with a minimal polling payload', async () => {
  const jobsService = new JobsService({
    extractionRepository: {
      attachJobToExtraction: async () => buildExtractionRecord(),
      createExtraction: async () => buildExtractionRecord(),
      getLatestExtractionByDocumentId: async () => {
        throw new Error('Extraction lookup should not run for processing jobs.');
      },
      updateExtractionFailure: async () => buildExtractionRecord({ status: 'FAILED' }),
    },
    jobRepository: {
      createJob: async () => buildJobRecord(),
      getJobByIdOrNull: async () => buildJobRecord({ status: 'PROCESSING' }),
      markJobFailed: async () => buildJobRecord({ status: 'FAILED' }),
    },
    documentRepository: {
      updateDocumentStorageInfo: async () => {
        throw new Error('Document updates are not expected in polling.');
      },
    },
  } satisfies JobsServiceDependencies);

  const result = await jobsService.getJobStatus('job-1');

  assert.deepEqual(result, {
    jobId: 'job-1',
    status: 'PROCESSING',
    progress: null,
  });
});

test('getJobStatus returns the extraction payload for completed jobs', async () => {
  const jobsService = new JobsService({
    extractionRepository: {
      attachJobToExtraction: async () => buildExtractionRecord(),
      createExtraction: async () => buildExtractionRecord(),
      getLatestExtractionByDocumentId: async () =>
        buildExtractionRecord({
          status: 'SUCCESS',
          documentType: 'COC',
          officerCategory: 'DECK',
          confidence: 'HIGH',
          extractedDataJson: {
            rank: 'Captain',
          },
        }),
      updateExtractionFailure: async () => buildExtractionRecord({ status: 'FAILED' }),
    },
    jobRepository: {
      createJob: async () => buildJobRecord(),
      getJobByIdOrNull: async () => buildJobRecord({ status: 'COMPLETE' }),
      markJobFailed: async () => buildJobRecord({ status: 'FAILED' }),
    },
    documentRepository: {
      updateDocumentStorageInfo: async () => {
        throw new Error('Document updates are not expected in polling.');
      },
    },
  } satisfies JobsServiceDependencies);

  const result = await jobsService.getJobStatus('job-1');

  assert.deepEqual(result, {
    jobId: 'job-1',
    status: 'COMPLETE',
    result: {
      documentId: 'document-1',
      extraction: {
        documentType: 'COC',
        officerCategory: 'DECK',
        confidence: 'HIGH',
        extractedData: {
          rank: 'Captain',
        },
      },
    },
  });
});

test('getJobStatus returns clean failure details for failed jobs', async () => {
  const jobsService = new JobsService({
    extractionRepository: {
      attachJobToExtraction: async () => buildExtractionRecord(),
      createExtraction: async () => buildExtractionRecord(),
      getLatestExtractionByDocumentId: async () => {
        throw new Error('Extraction lookup should not run for failed jobs.');
      },
      updateExtractionFailure: async () => buildExtractionRecord({ status: 'FAILED' }),
    },
    jobRepository: {
      createJob: async () => buildJobRecord(),
      getJobByIdOrNull: async () =>
        buildJobRecord({
          status: 'FAILED',
          errorCode: 'LLM_TIMEOUT',
          errorMessage: 'LLM request timed out after 30000ms.',
          retryable: true,
        }),
      markJobFailed: async () => buildJobRecord({ status: 'FAILED' }),
    },
    documentRepository: {
      updateDocumentStorageInfo: async () => {
        throw new Error('Document updates are not expected in polling.');
      },
    },
  } satisfies JobsServiceDependencies);

  const result = await jobsService.getJobStatus('job-1');

  assert.deepEqual(result, {
    jobId: 'job-1',
    status: 'FAILED',
    error: {
      code: 'LLM_TIMEOUT',
      message: 'LLM request timed out after 30000ms.',
    },
    retryable: true,
  });
});

test('getJobStatus rejects unknown job ids', async () => {
  const jobsService = new JobsService({
    extractionRepository: {
      attachJobToExtraction: async () => buildExtractionRecord(),
      createExtraction: async () => buildExtractionRecord(),
      getLatestExtractionByDocumentId: async () => null,
      updateExtractionFailure: async () => buildExtractionRecord({ status: 'FAILED' }),
    },
    jobRepository: {
      createJob: async () => buildJobRecord(),
      getJobByIdOrNull: async () => null,
      markJobFailed: async () => buildJobRecord({ status: 'FAILED' }),
    },
    documentRepository: {
      updateDocumentStorageInfo: async () => {
        throw new Error('Document updates are not expected in polling.');
      },
    },
  } satisfies JobsServiceDependencies);

  await assert.rejects(
    () => jobsService.getJobStatus('missing-job'),
    (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.statusCode, 404);
      assert.equal(error.errorCode, 'JOB_NOT_FOUND');
      return true;
    }
  );
});
