import assert from 'node:assert/strict';
import test from 'node:test';

import { SessionService, SessionServiceDependencies } from '../../../src/services/session/session.service';
import { ApiError } from '../../../src/utils/apiError';

const now = new Date('2026-03-25T00:00:00.000Z');

const buildSession = (overrides: Record<string, unknown> = {}) => {
  return {
    id: 'session-1',
    createdAt: new Date('2026-03-24T00:00:00.000Z'),
    updatedAt: new Date('2026-03-24T00:00:00.000Z'),
    ...overrides,
  };
};

const buildDocument = (overrides: Record<string, unknown> = {}) => {
  return {
    id: 'document-1',
    sessionId: 'session-1',
    originalFileName: 'sample.pdf',
    mimeType: 'application/pdf',
    fileSizeBytes: 1024,
    sha256Hash: 'abc123',
    storageKey: null,
    processingStatus: 'COMPLETE',
    createdAt: new Date('2026-03-24T12:00:00.000Z'),
    updatedAt: new Date('2026-03-24T12:00:00.000Z'),
    ...overrides,
  };
};

const buildExtraction = (overrides: Record<string, unknown> = {}) => {
  return {
    id: 'ext-1',
    sessionId: 'session-1',
    documentId: 'document-1',
    jobId: null,
    attemptNumber: 1,
    status: 'SUCCESS',
    confidence: 'HIGH',
    documentType: 'COC',
    officerCategory: 'DECK',
    highestSeverity: null,
    holderName: null,
    nationality: null,
    documentNumber: null,
    issueDate: null,
    expiryDate: new Date('2027-03-25T00:00:00.000Z'),
    summary: null,
    extractedDataJson: {
      rank: 'Captain',
    },
    rawLlmResponse: null,
    provider: 'fake',
    model: 'fake-model',
    promptVersion: 'phase-12-v1',
    repaired: false,
    retried: false,
    errorCode: null,
    errorMessage: null,
    createdAt: new Date('2026-03-24T12:05:00.000Z'),
    updatedAt: new Date('2026-03-24T12:05:00.000Z'),
    ...overrides,
  };
};

const createDependencies = (
  overrides: Partial<{
    session: Record<string, unknown> | null;
    documents: Array<Record<string, unknown>>;
    extractions: Record<string, Record<string, unknown> | null>;
  }> = {}
): SessionServiceDependencies => {
  const extractions = overrides.extractions ?? {};

  return {
    now: () => now,
    sessionRepository: {
      getSessionByIdOrNull: async () =>
        'session' in overrides
          ? (overrides.session as ReturnType<typeof buildSession> | null)
          : buildSession(),
    },
    documentRepository: {
      listDocumentsBySession: async () =>
        (overrides.documents as Array<ReturnType<typeof buildDocument>> | undefined) ?? [],
    },
    extractionRepository: {
      getLatestExtractionByDocumentId: async (documentId) =>
        (extractions[documentId] as ReturnType<typeof buildExtraction> | null | undefined) ?? null,
    },
  };
};

test('returns an empty session with OK health', async () => {
  const sessionService = new SessionService(
    createDependencies({
      documents: [],
    })
  );

  const result = await sessionService.getSessionDetails('session-1');

  assert.deepEqual(result, {
    sessionId: 'session-1',
    documents: [],
    overallHealth: 'OK',
  });
});

test('returns OK when all documents have successful extractions with no warnings', async () => {
  const sessionService = new SessionService(
    createDependencies({
      documents: [buildDocument()],
      extractions: {
        'document-1': buildExtraction(),
      },
    })
  );

  const result = await sessionService.getSessionDetails('session-1');

  assert.deepEqual(result, {
    sessionId: 'session-1',
    documents: [
      {
        documentId: 'document-1',
        fileName: 'sample.pdf',
        mimeType: 'application/pdf',
        uploadedAt: '2026-03-24T12:00:00.000Z',
        extraction: {
          status: 'SUCCESS',
          documentType: 'COC',
          officerCategory: 'DECK',
          confidence: 'HIGH',
          extractedData: {
            rank: 'Captain',
          },
          error: null,
        },
      },
    ],
    overallHealth: 'OK',
  });
});

test('returns WARN when a document is pending or low confidence', async () => {
  const sessionService = new SessionService(
    createDependencies({
      documents: [buildDocument(), buildDocument({ id: 'document-2', originalFileName: 'deck.png' })],
      extractions: {
        'document-1': buildExtraction({
          confidence: 'LOW',
        }),
        'document-2': null,
      },
    })
  );

  const result = await sessionService.getSessionDetails('session-1');

  assert.equal(result.overallHealth, 'WARN');
  assert.deepEqual(result.documents[1], {
    documentId: 'document-2',
    fileName: 'deck.png',
    mimeType: 'application/pdf',
    uploadedAt: '2026-03-24T12:00:00.000Z',
    extraction: {
      status: 'PENDING',
      documentType: null,
      officerCategory: null,
      confidence: null,
      extractedData: {},
      error: null,
    },
  });
});

test('returns CRITICAL when any extraction failed', async () => {
  const sessionService = new SessionService(
    createDependencies({
      documents: [buildDocument()],
      extractions: {
        'document-1': buildExtraction({
          status: 'FAILED',
          confidence: null,
          documentType: null,
          officerCategory: null,
          extractedDataJson: null,
          errorCode: 'LLM_TIMEOUT',
          errorMessage: 'LLM request timed out after 30000ms.',
        }),
      },
    })
  );

  const result = await sessionService.getSessionDetails('session-1');

  assert.equal(result.overallHealth, 'CRITICAL');
  assert.deepEqual(result.documents[0].extraction, {
    status: 'FAILED',
    documentType: null,
    officerCategory: null,
    confidence: null,
    extractedData: {},
    error: {
      code: 'LLM_TIMEOUT',
      message: 'LLM request timed out after 30000ms.',
    },
  });
});

test('returns CRITICAL when a successful extraction is already expired', async () => {
  const sessionService = new SessionService(
    createDependencies({
      documents: [buildDocument()],
      extractions: {
        'document-1': buildExtraction({
          expiryDate: new Date('2026-03-20T00:00:00.000Z'),
        }),
      },
    })
  );

  const result = await sessionService.getSessionDetails('session-1');

  assert.equal(result.overallHealth, 'CRITICAL');
});

test('rejects unknown sessions', async () => {
  const sessionService = new SessionService(
    createDependencies({
      session: null,
    })
  );

  await assert.rejects(
    () => sessionService.getSessionDetails('missing-session'),
    (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.statusCode, 404);
      assert.equal(error.errorCode, 'SESSION_NOT_FOUND');
      return true;
    }
  );
});
