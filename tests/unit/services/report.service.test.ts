import assert from 'node:assert/strict';
import test from 'node:test';

import { ReportService } from '../../../src/services/report/report.service';
import { ApiError } from '../../../src/errors';

const buildSession = (overrides: Record<string, unknown> = {}) => {
  return {
    id: 'session-1',
    createdAt: new Date('2026-03-25T00:00:00.000Z'),
    updatedAt: new Date('2026-03-25T00:00:00.000Z'),
    ...overrides,
  };
};

const buildSessionDetails = (overrides: Record<string, unknown> = {}) => {
  return {
    sessionId: 'session-1',
    documents: [
      {
        documentId: 'document-1',
        fileName: 'sample.pdf',
        mimeType: 'application/pdf',
        uploadedAt: '2026-03-25T00:00:00.000Z',
        extraction: {
          status: 'SUCCESS' as const,
          documentType: 'COC',
          officerCategory: 'DECK' as const,
          confidence: 'HIGH' as const,
          extractedData: {},
          error: null,
        },
      },
    ],
    overallHealth: 'OK' as const,
    ...overrides,
  };
};

test('builds a report from the latest successful validation', async () => {
  const reportService = new ReportService({
    now: () => new Date('2026-03-25T12:00:00.000Z'),
    sessionRepository: {
      getSessionByIdOrNull: async () => buildSession(),
    },
    sessionService: {
      getSessionDetails: async () => buildSessionDetails(),
    },
    validationRepository: {
      getLatestValidationBySessionId: async () => ({
        id: 'validation-1',
        sessionId: 'session-1',
        status: 'SUCCESS',
        overallDecision: 'CONDITIONAL',
        overallSeverity: 'HIGH',
        summary: 'The medical certificate expires soon.',
        resultJson: {
          overallStatus: 'WARN',
          issues: [
            {
              type: 'EXPIRY',
              severity: 'HIGH',
              message: 'The medical certificate expires soon.',
              documentType: 'MEDICAL',
            },
          ],
          summary: 'The medical certificate expires soon.',
        },
        rawLlmResponse: null,
        provider: 'fake',
        model: 'fake-model',
        errorCode: null,
        errorMessage: null,
        createdAt: new Date('2026-03-25T11:00:00.000Z'),
        updatedAt: new Date('2026-03-25T11:00:00.000Z'),
      }),
    },
  });

  const result = await reportService.getSessionReport('session-1');

  assert.deepEqual(result, {
    sessionId: 'session-1',
    generatedAt: '2026-03-25T12:00:00.000Z',
    overallStatus: 'WARN',
    summary: 'The medical certificate expires soon.',
    documents: [
      {
        documentId: 'document-1',
        fileName: 'sample.pdf',
        status: 'SUCCESS',
        documentType: 'COC',
        confidence: 'HIGH',
        expiryDate: null,
      },
    ],
    issues: [
      {
        type: 'EXPIRY',
        severity: 'HIGH',
        message: 'The medical certificate expires soon.',
        documentType: 'MEDICAL',
      },
    ],
    validation: {
      validationId: 'validation-1',
      createdAt: '2026-03-25T11:00:00.000Z',
    },
  });
});

test('falls back to session health when no successful validation exists', async () => {
  const reportService = new ReportService({
    now: () => new Date('2026-03-25T12:00:00.000Z'),
    sessionRepository: {
      getSessionByIdOrNull: async () => buildSession(),
    },
    sessionService: {
      getSessionDetails: async () =>
        buildSessionDetails({
          overallHealth: 'CRITICAL',
        }),
    },
    validationRepository: {
      getLatestValidationBySessionId: async () => null,
    },
  });

  const result = await reportService.getSessionReport('session-1');

  assert.equal(result.overallStatus, 'CRITICAL');
  assert.equal(result.validation, null);
  assert.equal(result.issues.length, 0);
});

test('rejects unknown sessions', async () => {
  const reportService = new ReportService({
    sessionRepository: {
      getSessionByIdOrNull: async () => null,
    },
    sessionService: {
      getSessionDetails: async () => buildSessionDetails(),
    },
    validationRepository: {
      getLatestValidationBySessionId: async () => null,
    },
  });

  await assert.rejects(
    () => reportService.getSessionReport('missing-session'),
    (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.statusCode, 404);
      assert.equal(error.errorCode, 'SESSION_NOT_FOUND');
      return true;
    }
  );
});
