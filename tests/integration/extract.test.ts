import assert from 'node:assert/strict';
import test, { describe, beforeEach } from 'node:test';

import { ExtractService } from '../../src/services/extract';

const MOCK_PROVIDER = 'test-provider';
const MOCK_MODEL = 'test-model';

const createMockProcessedFile = () => ({
  originalFileName: 'test-certificate.pdf',
  mimeType: 'application/pdf',
  fileSizeBytes: 1024,
  sha256Hash: 'abc123def456',
  base64Content: 'dGVzdA==',
});

const createMockLLMResponse = (confidence: string = 'HIGH') => ({
  rawResponse: JSON.stringify({
    documentType: 'COC',
    officerCategory: 'DECK',
    confidence,
    summary: 'Certificate of competency for deck officer',
    holderName: 'John Doe',
    nationality: 'Norwegian',
    documentNumber: 'NOR-12345',
    issueDate: '2024-01-15',
    expiryDate: '2029-01-15',
    highestSeverity: null,
    extractedData: { issuingAuthority: 'NMA' },
  }),
  provider: MOCK_PROVIDER,
  model: MOCK_MODEL,
  parsed: {
    documentType: 'COC',
    officerCategory: 'DECK',
    confidence,
    summary: 'Certificate of competency for deck officer',
    holderName: 'John Doe',
    nationality: 'Norwegian',
    documentNumber: 'NOR-12345',
    issueDate: '2024-01-15',
    expiryDate: '2029-01-15',
    highestSeverity: null,
    extractedData: { issuingAuthority: 'NMA' },
  },
  initialRawResponse: '{}',
  finalRawResponse: '{}',
  repaired: false,
  retried: false,
});

const createMockSession = (id: string = 'session-1') => ({
  id,
  createdAt: new Date(),
  updatedAt: new Date(),
});

const createMockDocument = (sessionId: string, id: string = 'doc-1') => ({
  id,
  sessionId,
  originalFileName: 'test-certificate.pdf',
  mimeType: 'application/pdf',
  fileSizeBytes: 1024,
  sha256Hash: 'abc123def456',
  storageKey: null,
  processingStatus: 'PENDING' as const,
  createdAt: new Date(),
  updatedAt: new Date(),
});

const createMockExtraction = (sessionId: string, documentId: string, id: string = 'ext-1') => ({
  id,
  sessionId,
  documentId,
  jobId: null,
  attemptNumber: 1,
  status: 'SUCCESS' as const,
  confidence: 'HIGH' as const,
  documentType: 'COC',
  officerCategory: 'DECK' as const,
  highestSeverity: null,
  holderName: 'John Doe',
  nationality: 'Norwegian',
  documentNumber: 'NOR-12345',
  issueDate: new Date('2024-01-15'),
  expiryDate: new Date('2029-01-15'),
  summary: 'Certificate of competency for deck officer',
  extractedDataJson: { issuingAuthority: 'NMA' },
  rawLlmResponse: '{}',
  provider: MOCK_PROVIDER,
  model: MOCK_MODEL,
  promptVersion: 'phase-12-v1',
  repaired: false,
  retried: false,
  errorCode: null,
  errorMessage: null,
  createdAt: new Date(),
  updatedAt: new Date(),
});

describe('ExtractService integration', () => {
  let service: ExtractService;
  let mockDocumentRepository: any;
  let mockExtractionRepository: any;
  let mockSessionRepository: any;
  let mockLLMService: any;
  let mockJobsService: any;

  beforeEach(() => {
    mockSessionRepository = {
      createSession: async () => createMockSession(),
      getSessionByIdOrNull: async (id: string) => createMockSession(id),
    };

    mockDocumentRepository = {
      createDocument: async (data: any) => createMockDocument(data.sessionId),
      updateDocumentStorageInfo: async () => ({}),
      findDocumentBySessionAndHash: async () => null,
    };

    mockExtractionRepository = {
      createExtraction: async (data: any) => createMockExtraction(data.sessionId, data.documentId),
      updateExtractionSuccess: async (_id: string, fields: any) => ({
        ...createMockExtraction('session-1', 'doc-1'),
        ...fields,
      }),
      updateExtractionFailure: async () => ({}),
      getExtractionByIdOrNull: async () => null,
      getLatestExtractionByDocumentId: async () => null,
      markExtractionPending: async () => createMockExtraction('session-1', 'doc-1'),
      attachJobToExtraction: async () => ({}),
    };

    mockLLMService = {
      extractDocument: async () => createMockLLMResponse(),
    };

    mockJobsService = {
      createAsyncJob: async (input: any) => ({
        jobId: 'job-1',
        sessionId: input.sessionId,
      }),
    };

    service = new ExtractService({
      documentRepository: mockDocumentRepository,
      extractionRepository: mockExtractionRepository,
      sessionRepository: mockSessionRepository,
      llmService: mockLLMService,
      jobsService: mockJobsService,
    });
  });

  test('sync extraction returns 200 with valid extraction result', async () => {
    const result = await service.handleSyncExtraction({
      mode: 'sync',
      file: {
        originalname: 'test-certificate.pdf',
        mimetype: 'application/pdf',
        buffer: Buffer.from('test'),
        size: 4,
      } as any,
    });

    assert.equal(result.statusCode, 200);
    assert.equal(result.deduplicated, false);
    assert.ok(result.response.sessionId);
    assert.ok(result.response.documentId);
    assert.ok(result.response.extraction);
    assert.equal(typeof result.response.extraction.documentType, 'string');
    assert.equal(typeof result.response.extraction.officerCategory, 'string');
    assert.ok(['LOW', 'MEDIUM', 'HIGH'].includes(result.response.extraction.confidence));
    assert.equal(typeof result.response.extraction.extractedData, 'object');
  });

  test('sync extraction returns deduplicated response when document exists', async () => {
    mockDocumentRepository.findDocumentBySessionAndHash = async () =>
      createMockDocument('session-1');

    mockExtractionRepository.getLatestExtractionByDocumentId = async () =>
      createMockExtraction('session-1', 'doc-1');

    const result = await service.handleSyncExtraction({
      mode: 'sync',
      sessionId: 'session-1',
      file: {
        originalname: 'test-certificate.pdf',
        mimetype: 'application/pdf',
        buffer: Buffer.from('test'),
        size: 4,
      } as any,
    });

    assert.equal(result.statusCode, 200);
    assert.equal(result.deduplicated, true);
  });

  test('async extraction returns 202 with jobId', async () => {
    const result = await service.handleAsyncExtraction({
      mode: 'async',
      file: {
        originalname: 'test-certificate.pdf',
        mimetype: 'application/pdf',
        buffer: Buffer.from('test'),
        size: 4,
      } as any,
    });

    assert.equal(result.statusCode, 202);
    assert.equal(result.deduplicated, false);
    assert.ok('jobId' in result.response);
    assert.ok('sessionId' in result.response);
  });

  test('async extraction returns deduplicated response when document exists', async () => {
    mockDocumentRepository.findDocumentBySessionAndHash = async () =>
      createMockDocument('session-1');

    mockExtractionRepository.getLatestExtractionByDocumentId = async () =>
      createMockExtraction('session-1', 'doc-1');

    const result = await service.handleAsyncExtraction({
      mode: 'async',
      sessionId: 'session-1',
      file: {
        originalname: 'test-certificate.pdf',
        mimetype: 'application/pdf',
        buffer: Buffer.from('test'),
        size: 4,
      } as any,
    });

    assert.equal(result.statusCode, 200);
    assert.equal(result.deduplicated, true);
  });
});

describe('async job lifecycle', () => {
  test('job status returns COMPLETE after processing', async () => {
    const { JobsService } = await import('../../src/services/jobs/jobs.service');

    const mockJobRepository = {
      createJob: async (data: any) => ({
        id: 'job-1',
        ...data,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      getJobByIdOrNull: async () => ({
        id: 'job-1',
        sessionId: 'session-1',
        documentId: 'doc-1',
        status: 'COMPLETE' as const,
        attempts: 1,
        maxAttempts: 2,
        retryable: false,
        errorCode: null,
        errorMessage: null,
        payloadJson: null,
        startedAt: new Date(),
        lastHeartbeatAt: null,
        completedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      markJobFailed: async () => ({}),
    };

    const mockExtractionRepository = {
      createExtraction: async (data: any) => createMockExtraction(data.sessionId, data.documentId),
      attachJobToExtraction: async () => ({}),
      getLatestExtractionByDocumentId: async () =>
        createMockExtraction('session-1', 'doc-1'),
      updateExtractionFailure: async () => ({}),
    };

    const mockDocumentRepository = {
      updateDocumentStorageInfo: async () => ({}),
    };

    const jobsService = new JobsService({
      jobRepository: mockJobRepository,
      extractionRepository: mockExtractionRepository,
      documentRepository: mockDocumentRepository,
    });

    const status = await jobsService.getJobStatus('job-1');

    assert.equal(status.jobId, 'job-1');
    assert.equal(status.status, 'COMPLETE');
    assert.ok('result' in status);

    if (status.status === 'COMPLETE') {
      assert.ok(status.result.documentId);
      assert.ok(status.result.extraction);
      assert.equal(typeof status.result.extraction.documentType, 'string');
      assert.ok(['LOW', 'MEDIUM', 'HIGH'].includes(status.result.extraction.confidence));
    }
  });

  test('job status returns FAILED with error details', async () => {
    const { JobsService } = await import('../../src/services/jobs/jobs.service');

    const mockJobRepository = {
      createJob: async () => ({}),
      getJobByIdOrNull: async () => ({
        id: 'job-2',
        sessionId: 'session-1',
        documentId: 'doc-1',
        status: 'FAILED' as const,
        attempts: 2,
        maxAttempts: 2,
        retryable: false,
        errorCode: 'LLM_TIMEOUT',
        errorMessage: 'LLM request timed out',
        payloadJson: null,
        startedAt: new Date(),
        lastHeartbeatAt: null,
        completedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      markJobFailed: async () => ({}),
    };

    const jobsService = new JobsService({
      jobRepository: mockJobRepository,
      extractionRepository: {} as any,
      documentRepository: {} as any,
    });

    const status = await jobsService.getJobStatus('job-2');

    assert.equal(status.jobId, 'job-2');
    assert.equal(status.status, 'FAILED');

    if (status.status === 'FAILED') {
      assert.equal(status.error.code, 'LLM_TIMEOUT');
      assert.equal(status.retryable, false);
    }
  });

  test('job status returns QUEUED for pending jobs', async () => {
    const { JobsService } = await import('../../src/services/jobs/jobs.service');

    const mockJobRepository = {
      createJob: async () => ({}),
      getJobByIdOrNull: async () => ({
        id: 'job-3',
        sessionId: 'session-1',
        documentId: 'doc-1',
        status: 'QUEUED' as const,
        attempts: 0,
        maxAttempts: 2,
        retryable: false,
        errorCode: null,
        errorMessage: null,
        payloadJson: {},
        startedAt: null,
        lastHeartbeatAt: null,
        completedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      markJobFailed: async () => ({}),
    };

    const jobsService = new JobsService({
      jobRepository: mockJobRepository,
      extractionRepository: {} as any,
      documentRepository: {} as any,
    });

    const status = await jobsService.getJobStatus('job-3');

    assert.equal(status.jobId, 'job-3');
    assert.equal(status.status, 'QUEUED');
    assert.equal(status.progress, null);
  });
});
