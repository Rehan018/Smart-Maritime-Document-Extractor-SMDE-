import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';

import { LLMProviderError, LLMService, LLMTimeoutError } from '../../../src/llm';
import { LLMExtractInput, LLMProviderOutput, LLMTextInput } from '../../../src/llm/llm.types';
import { LLMProvider } from '../../../src/llm/providers/base.provider';
import { computeSHA256 } from '../../../src/utils/file';
import { ApiError } from '../../../src/utils/apiError';
import {
  ExtractService,
  ExtractServiceDependencies,
} from '../../../src/services/extract/extract.service';
import { ProcessedFile } from '../../../src/utils/file';

class FakeLLMProvider implements LLMProvider {
  readonly calls: LLMExtractInput[] = [];
  readonly textCalls: LLMTextInput[] = [];

  constructor(
    private readonly responses: Array<string | Error>,
    private readonly onCall?: () => void
  ) {}

  async extractDocument(input: LLMExtractInput): Promise<LLMProviderOutput> {
    this.calls.push(input);
    this.onCall?.();

    const response = this.responses.shift();

    if (response === undefined) {
      throw new Error('No fake LLM response configured.');
    }

    if (response instanceof Error) {
      throw response;
    }

    return {
      rawResponse: response,
      provider: 'fake',
      model: 'fake-model',
    };
  }

  async generateText(input: LLMTextInput): Promise<LLMProviderOutput> {
    this.textCalls.push(input);
    this.onCall?.();

    const response = this.responses.shift();

    if (response === undefined) {
      throw new Error('No fake LLM response configured.');
    }

    if (response instanceof Error) {
      throw response;
    }

    return {
      rawResponse: response,
      provider: 'fake',
      model: 'fake-model',
    };
  }
}

const processedFile: ProcessedFile = {
  originalFileName: 'sample.pdf',
  mimeType: 'application/pdf',
  fileSizeBytes: 1024,
  sha256Hash: 'abc123',
  base64Content: 'ZmFrZQ==',
};

const uploadBuffer = Buffer.from('fake pdf document');

const uploadFile: Express.Multer.File = {
  fieldname: 'document',
  originalname: 'sample.pdf',
  encoding: '7bit',
  mimetype: 'application/pdf',
  size: uploadBuffer.byteLength,
  buffer: uploadBuffer,
  destination: '',
  filename: 'sample.pdf',
  path: '',
  stream: Readable.from([]),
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

const createDependencies = (
  provider: LLMProvider,
  overrides: Partial<{
    onCreateExtraction: (data: Record<string, unknown>) => void;
    onCreateDocument: (data: Record<string, unknown>) => void;
    onUpdateSuccess: (data: Record<string, unknown>) => void;
    onUpdateFailure: (data: Record<string, unknown>) => void;
    onDocumentStatus: (status: string) => void;
    sessionId: string;
    createSession: boolean;
    sessionLookupResult: Record<string, unknown> | null;
    deduplicatedDocument: Record<string, unknown> | null;
    deduplicatedExtraction: Record<string, unknown> | null;
  }> = {}
): ExtractServiceDependencies => {
  const sessionId = overrides.sessionId ?? 'session-1';

  return {
    llmService: new LLMService(provider),
    documentRepository: {
      updateDocumentStorageInfo: async (_documentId, data) => {
        overrides.onDocumentStatus?.(data.processingStatus);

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
      createDocument: async (data) => {
        overrides.onCreateDocument?.(data as unknown as Record<string, unknown>);
        return {
          id: 'document-1',
          sessionId: data.sessionId,
          originalFileName: data.originalFileName,
          mimeType: data.mimeType,
          fileSizeBytes: data.fileSizeBytes,
          sha256Hash: data.sha256Hash,
          storageKey: null,
          processingStatus: data.processingStatus,
          createdAt: new Date('2026-03-25T00:00:00.000Z'),
          updatedAt: new Date('2026-03-25T00:00:00.000Z'),
        };
      },
      findDocumentBySessionAndHash: async () =>
        (overrides.deduplicatedDocument as
          | {
              id: string;
              sessionId: string;
              originalFileName: string;
              mimeType: string;
              fileSizeBytes: number;
              sha256Hash: string;
              storageKey: string | null;
              processingStatus: string;
              createdAt: Date;
              updatedAt: Date;
            }
          | null) ?? null,
    },
    extractionRepository: {
      createExtraction: async (data) => {
        overrides.onCreateExtraction?.(data as unknown as Record<string, unknown>);
        return buildExtractionRecord(data as unknown as Record<string, unknown>);
      },
      markExtractionPending: async (_extractionId, data) =>
        buildExtractionRecord({
          ...data,
          status: 'PENDING',
        }),
      getExtractionByIdOrNull: async () => null,
      getLatestExtractionByDocumentId: async () =>
        (overrides.deduplicatedExtraction as ReturnType<typeof buildExtractionRecord> | null) ??
        null,
      attachJobToExtraction: async () => buildExtractionRecord(),
      updateExtractionSuccess: async (_extractionId, data) => {
        overrides.onUpdateSuccess?.(data as unknown as Record<string, unknown>);
        return buildExtractionRecord({
          ...data,
          status: 'SUCCESS',
        });
      },
      updateExtractionFailure: async (_extractionId, data) => {
        overrides.onUpdateFailure?.(data as unknown as Record<string, unknown>);
        return buildExtractionRecord({
          ...data,
          status: 'FAILED',
        });
      },
    },
    sessionRepository: {
      createSession: async () => {
        if (overrides.createSession === false) {
          throw new Error('createSession should not be called in this test.');
        }

        return {
          id: sessionId,
          createdAt: new Date('2026-03-25T00:00:00.000Z'),
          updatedAt: new Date('2026-03-25T00:00:00.000Z'),
        };
      },
      getSessionByIdOrNull: async () => {
        if (overrides.sessionLookupResult !== undefined) {
          return overrides.sessionLookupResult as
            | {
                id: string;
                createdAt: Date;
                updatedAt: Date;
              }
            | null;
        }

        return {
          id: sessionId,
          createdAt: new Date('2026-03-25T00:00:00.000Z'),
          updatedAt: new Date('2026-03-25T00:00:00.000Z'),
        };
      },
    },
  };
};

test('handleSyncExtraction processes a new file through the full sync path', async () => {
  let createdDocument: Record<string, unknown> | null = null;
  const provider = new FakeLLMProvider([
    '{"documentType":"COC","officerCategory":"DECK","confidence":"MEDIUM","extractedData":{"rank":"Chief Officer"}}',
  ]);
  const extractService = new ExtractService(
    createDependencies(provider, {
      onCreateDocument: (data) => {
        createdDocument = data;
      },
    })
  );

  const result = await extractService.handleSyncExtraction({
    mode: 'sync',
    file: uploadFile,
  });

  assert.equal(result.statusCode, 200);
  assert.equal(result.deduplicated, false);
  assert.equal(result.response.sessionId, 'session-1');
  assert.equal(result.response.documentId, 'document-1');
  assert.deepEqual(result.response.extraction, {
    documentType: 'COC',
    officerCategory: 'DECK',
    confidence: 'MEDIUM',
    extractedData: {
      rank: 'Chief Officer',
    },
  });
  assert.equal(createdDocument?.sha256Hash, computeSHA256(uploadBuffer));
  assert.equal(provider.calls.length, 1);
});

test('handleSyncExtraction reuses a successful extraction for duplicate files', async () => {
  const provider = new FakeLLMProvider([]);
  const extractService = new ExtractService(
    createDependencies(provider, {
      createSession: false,
      sessionLookupResult: {
        id: 'session-1',
        createdAt: new Date('2026-03-25T00:00:00.000Z'),
        updatedAt: new Date('2026-03-25T00:00:00.000Z'),
      },
      deduplicatedDocument: {
        id: 'document-1',
        sessionId: 'session-1',
        originalFileName: 'sample.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: uploadBuffer.byteLength,
        sha256Hash: computeSHA256(uploadBuffer),
        storageKey: null,
        processingStatus: 'COMPLETE',
        createdAt: new Date('2026-03-25T00:00:00.000Z'),
        updatedAt: new Date('2026-03-25T00:00:00.000Z'),
      },
      deduplicatedExtraction: buildExtractionRecord({
        status: 'SUCCESS',
        documentType: 'COC',
        officerCategory: 'DECK',
        confidence: 'HIGH',
        extractedDataJson: {
          rank: 'Captain',
        },
      }),
    })
  );

  const result = await extractService.handleSyncExtraction({
    mode: 'sync',
    sessionId: 'session-1',
    file: uploadFile,
  });

  assert.equal(result.statusCode, 200);
  assert.equal(result.deduplicated, true);
  assert.deepEqual(result.response.extraction, {
    documentType: 'COC',
    officerCategory: 'DECK',
    confidence: 'HIGH',
    extractedData: {
      rank: 'Captain',
    },
  });
  assert.equal(provider.calls.length, 0);
});

test('handleSyncExtraction returns the stored failure for duplicate failed extractions', async () => {
  const provider = new FakeLLMProvider([]);
  const extractService = new ExtractService(
    createDependencies(provider, {
      createSession: false,
      sessionLookupResult: {
        id: 'session-1',
        createdAt: new Date('2026-03-25T00:00:00.000Z'),
        updatedAt: new Date('2026-03-25T00:00:00.000Z'),
      },
      deduplicatedDocument: {
        id: 'document-1',
        sessionId: 'session-1',
        originalFileName: 'sample.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: uploadBuffer.byteLength,
        sha256Hash: computeSHA256(uploadBuffer),
        storageKey: null,
        processingStatus: 'FAILED',
        createdAt: new Date('2026-03-25T00:00:00.000Z'),
        updatedAt: new Date('2026-03-25T00:00:00.000Z'),
      },
      deduplicatedExtraction: buildExtractionRecord({
        status: 'FAILED',
        errorCode: 'LLM_JSON_PARSE_FAIL',
        errorMessage: 'Stored parse failure.',
      }),
    })
  );

  await assert.rejects(
    () =>
      extractService.handleSyncExtraction({
        mode: 'sync',
        sessionId: 'session-1',
        file: uploadFile,
      }),
    (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.statusCode, 422);
      assert.equal(error.errorCode, 'LLM_JSON_PARSE_FAIL');
      return true;
    }
  );

  assert.equal(provider.calls.length, 0);
});

test('handleSyncExtraction rejects unknown session ids', async () => {
  const provider = new FakeLLMProvider([]);
  const extractService = new ExtractService(
    createDependencies(provider, {
      createSession: false,
      sessionLookupResult: null,
    })
  );

  await assert.rejects(
    () =>
      extractService.handleSyncExtraction({
        mode: 'sync',
        sessionId: 'missing-session',
        file: uploadFile,
      }),
    (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.statusCode, 404);
      assert.equal(error.errorCode, 'SESSION_NOT_FOUND');
      return true;
    }
  );
});

test('creates a pending extraction before the LLM call and marks it successful', async () => {
  const events: string[] = [];
  let successPayload: Record<string, unknown> | null = null;
  const provider = new FakeLLMProvider(
    [
      '{"documentType":"COC","officerCategory":"DECK","confidence":"MEDIUM","extractedData":{"rank":"Chief Officer"}}',
    ],
    () => {
      events.push('llm:extract');
    }
  );
  const extractService = new ExtractService(
    createDependencies(provider, {
      onDocumentStatus: (status) => events.push(`document:${status}`),
      onCreateExtraction: () => events.push('extraction:create'),
      onUpdateSuccess: (data) => {
        successPayload = data;
        events.push('extraction:success');
      },
    })
  );

  await extractService.processDocumentExtraction({
    sessionId: 'session-1',
    documentId: 'document-1',
    processedFile,
  });

  assert.equal(provider.calls.length, 1);
  assert.deepEqual(events, [
    'document:PROCESSING',
    'extraction:create',
    'llm:extract',
    'extraction:success',
    'document:COMPLETE',
  ]);
  assert.equal(successPayload?.promptVersion, 'phase-12-v1');
  assert.equal(successPayload?.repaired, false);
  assert.equal(successPayload?.retried, false);
  assert.equal(successPayload?.documentType, 'COC');
});

test('stores timeout failures on the existing extraction row', async () => {
  let failurePayload: Record<string, unknown> | null = null;
  const provider = new FakeLLMProvider([
    new LLMTimeoutError('Timed out.', {
      provider: 'fake',
      model: 'fake-model',
      rawResponse: 'partial response',
    }),
  ]);
  const extractService = new ExtractService(
    createDependencies(provider, {
      onUpdateFailure: (data) => {
        failurePayload = data;
      },
    })
  );

  await assert.rejects(
    () =>
      extractService.processDocumentExtraction({
        sessionId: 'session-1',
        documentId: 'document-1',
        processedFile,
      }),
    (error: unknown) => {
      assert.ok(error instanceof LLMTimeoutError);
      return true;
    }
  );

  assert.equal(failurePayload?.errorCode, 'LLM_TIMEOUT');
  assert.equal(failurePayload?.rawLlmResponse, 'partial response');
  assert.equal(failurePayload?.provider, 'fake');
  assert.equal(failurePayload?.model, 'fake-model');
});

test('marks parse failures after repair as failed and keeps the repair trace', async () => {
  let failurePayload: Record<string, unknown> | null = null;
  const provider = new FakeLLMProvider([
    '```json\n{ "documentType": "COC", }\n```',
    'still not valid json {',
  ]);
  const extractService = new ExtractService(
    createDependencies(provider, {
      onUpdateFailure: (data) => {
        failurePayload = data;
      },
    })
  );

  await assert.rejects(
    () =>
      extractService.processDocumentExtraction({
        sessionId: 'session-1',
        documentId: 'document-1',
        processedFile,
      }),
    /Failed to parse JSON/
  );

  assert.equal(failurePayload?.errorCode, 'LLM_JSON_PARSE_FAIL');
  assert.equal(failurePayload?.repaired, true);
  assert.match(String(failurePayload?.rawLlmResponse), /Original response:/);
  assert.match(String(failurePayload?.rawLlmResponse), /Repair response:/);
});

test('stores provider failures raised during the repair attempt', async () => {
  let failurePayload: Record<string, unknown> | null = null;
  const provider = new FakeLLMProvider([
    '```json\n{ "documentType": "COC", }\n```',
    new LLMProviderError(502, 'Repair request failed.', 'LLM_PROVIDER_ERROR', {
      provider: 'fake',
      model: 'fake-model',
      rawResponse: 'repair failure payload',
    }),
  ]);
  const extractService = new ExtractService(
    createDependencies(provider, {
      onUpdateFailure: (data) => {
        failurePayload = data;
      },
    })
  );

  await assert.rejects(
    () =>
      extractService.processDocumentExtraction({
        sessionId: 'session-1',
        documentId: 'document-1',
        processedFile,
      }),
    (error: unknown) => {
      assert.ok(error instanceof LLMProviderError);
      return true;
    }
  );

  assert.equal(failurePayload?.errorCode, 'LLM_PROVIDER_ERROR');
  assert.equal(failurePayload?.repaired, true);
  assert.equal(failurePayload?.rawLlmResponse, 'repair failure payload');
});
