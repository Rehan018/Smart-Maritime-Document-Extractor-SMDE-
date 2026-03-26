import assert from 'node:assert/strict';
import test from 'node:test';

import { LLMParseError } from '../../../src/errors/llm.errors';
import { SessionValidationService } from '../../../src/services/session/validation.service';
import { ApiError } from '../../../src/utils/apiError';

const buildSession = (overrides: Record<string, unknown> = {}) => {
  return {
    id: 'session-1',
    createdAt: new Date('2026-03-25T00:00:00.000Z'),
    updatedAt: new Date('2026-03-25T00:00:00.000Z'),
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
    holderName: 'John Doe',
    nationality: 'IN',
    documentNumber: 'ABC123',
    issueDate: new Date('2025-01-01T00:00:00.000Z'),
    expiryDate: new Date('2027-01-01T00:00:00.000Z'),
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
    createdAt: new Date('2026-03-25T00:00:00.000Z'),
    updatedAt: new Date('2026-03-25T00:00:00.000Z'),
    ...overrides,
  };
};

test('validates a session with structured extractions and stores the result', async () => {
  let promptUsed = '';
  let createdValidationPayload: Record<string, unknown> | null = null;

  const validationService = new SessionValidationService({
    sessionRepository: {
      getSessionByIdOrNull: async () => buildSession(),
    },
    extractionRepository: {
      getSessionExtractions: async () => [
        buildExtraction(),
        buildExtraction({
          id: 'ext-2',
          documentId: 'document-2',
          documentType: 'MEDICAL',
          documentNumber: 'MED123',
          expiryDate: new Date('2026-11-01T00:00:00.000Z'),
          extractedDataJson: {
            restriction: 'None',
          },
        }),
      ],
    },
    validationRepository: {
      createValidation: async (data) => {
        createdValidationPayload = data as unknown as Record<string, unknown>;
        return {
          id: 'validation-1',
          sessionId: data.sessionId,
          status: data.status,
          overallDecision: data.overallDecision ?? null,
          overallSeverity: data.overallSeverity ?? null,
          summary: data.summary ?? null,
          resultJson: data.resultJson ?? null,
          rawLlmResponse: data.rawLlmResponse ?? null,
          provider: data.provider ?? null,
          model: data.model ?? null,
          errorCode: data.errorCode ?? null,
          errorMessage: data.errorMessage ?? null,
          createdAt: new Date('2026-03-25T00:00:00.000Z'),
          updatedAt: new Date('2026-03-25T00:00:00.000Z'),
        };
      },
      markValidationFailed: async () => {
        throw new Error('markValidationFailed should not run in this test.');
      },
    },
    llmService: {
      generateStructuredJson: async (prompt) => {
        promptUsed = prompt;

        return {
          provider: 'fake',
          model: 'fake-model',
          rawResponse:
            '{"overallStatus":"WARN","issues":[{"type":"EXPIRY","severity":"HIGH","message":"Medical certificate expires soon.","documentType":"MEDICAL"}],"summary":"One document needs attention soon."}',
          parsed: {
            overallStatus: 'WARN',
            issues: [
              {
                type: 'EXPIRY',
                severity: 'HIGH',
                message: 'Medical certificate expires soon.',
                documentType: 'MEDICAL',
              },
            ],
            summary: 'One document needs attention soon.',
          },
          initialRawResponse:
            '{"overallStatus":"WARN","issues":[{"type":"EXPIRY","severity":"HIGH","message":"Medical certificate expires soon.","documentType":"MEDICAL"}],"summary":"One document needs attention soon."}',
          finalRawResponse:
            '{"overallStatus":"WARN","issues":[{"type":"EXPIRY","severity":"HIGH","message":"Medical certificate expires soon.","documentType":"MEDICAL"}],"summary":"One document needs attention soon."}',
          repaired: false,
        };
      },
    },
  });

  const result = await validationService.validateSession('session-1');

  assert.match(promptUsed, /You are a maritime compliance officer reviewing seafarer documents/i);
  assert.match(promptUsed, /"documents": \[/);
  assert.match(promptUsed, /"documentType": "COC"/);
  assert.match(promptUsed, /"documentType": "MEDICAL"/);
  assert.deepEqual(result, {
    validationId: 'validation-1',
    sessionId: 'session-1',
    overallStatus: 'WARN',
    issues: [
      {
        type: 'EXPIRY',
        severity: 'HIGH',
        message: 'Medical certificate expires soon.',
        documentType: 'MEDICAL',
      },
    ],
    summary: 'One document needs attention soon.',
  });
  assert.equal(createdValidationPayload?.status, 'SUCCESS');
  assert.equal(createdValidationPayload?.overallDecision, 'CONDITIONAL');
  assert.equal(createdValidationPayload?.overallSeverity, 'HIGH');
});

test('rejects validation when fewer than two total extractions exist', async () => {
  const validationService = new SessionValidationService({
    sessionRepository: {
      getSessionByIdOrNull: async () => buildSession(),
    },
    extractionRepository: {
      getSessionExtractions: async () => [
        buildExtraction(),
      ],
    },
    validationRepository: {
      createValidation: async () => {
        throw new Error('Validation rows should not be created for insufficient documents.');
      },
      markValidationFailed: async () => {
        throw new Error('markValidationFailed should not run for insufficient documents.');
      },
    },
    llmService: {
      generateStructuredJson: async () => {
        throw new Error('LLM should not be called for insufficient documents.');
      },
    },
  });

  await assert.rejects(
    () => validationService.validateSession('session-1'),
    (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.statusCode, 400);
      assert.equal(error.errorCode, 'INSUFFICIENT_DOCUMENTS');
      return true;
    }
  );
});

test('stores failed validation rows when the LLM returns invalid structured output', async () => {
  let failedValidationPayload: Record<string, unknown> | null = null;

  const validationService = new SessionValidationService({
    sessionRepository: {
      getSessionByIdOrNull: async () => buildSession(),
    },
    extractionRepository: {
      getSessionExtractions: async () => [
        buildExtraction(),
        buildExtraction({
          id: 'ext-2',
          documentId: 'document-2',
          documentType: 'PASSPORT',
        }),
      ],
    },
    validationRepository: {
      createValidation: async (data) => {
        failedValidationPayload = data as unknown as Record<string, unknown>;
        return {
          id: 'validation-failed',
          sessionId: data.sessionId,
          status: data.status,
          overallDecision: null,
          overallSeverity: null,
          summary: null,
          resultJson: null,
          rawLlmResponse: data.rawLlmResponse ?? null,
          provider: data.provider ?? null,
          model: data.model ?? null,
          errorCode: data.errorCode ?? null,
          errorMessage: data.errorMessage ?? null,
          createdAt: new Date('2026-03-25T00:00:00.000Z'),
          updatedAt: new Date('2026-03-25T00:00:00.000Z'),
        };
      },
      markValidationFailed: async () => {
        throw new Error('markValidationFailed is not used by this service.');
      },
    },
    llmService: {
      generateStructuredJson: async () => {
        throw new LLMParseError('Validation response is missing a valid overallStatus.', {
          provider: 'fake',
          model: 'fake-model',
          rawResponse: '{"issues":[],"summary":"bad"}',
        });
      },
    },
  });

  await assert.rejects(
    () => validationService.validateSession('session-1'),
    (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.statusCode, 422);
      assert.equal(error.errorCode, 'LLM_JSON_PARSE_FAIL');
      return true;
    }
  );

  assert.equal(failedValidationPayload?.status, 'FAILED');
  assert.equal(failedValidationPayload?.errorCode, 'LLM_JSON_PARSE_FAIL');
  assert.equal(failedValidationPayload?.rawLlmResponse, '{"issues":[],"summary":"bad"}');
});

test('rejects unknown sessions', async () => {
  const validationService = new SessionValidationService({
    sessionRepository: {
      getSessionByIdOrNull: async () => null,
    },
    extractionRepository: {
      getSessionExtractions: async () => [],
    },
    validationRepository: {
      createValidation: async () => {
        throw new Error('Validation rows should not be created for missing sessions.');
      },
      markValidationFailed: async () => {
        throw new Error('markValidationFailed should not run for missing sessions.');
      },
    },
    llmService: {
      generateStructuredJson: async () => {
        throw new Error('LLM should not be called for missing sessions.');
      },
    },
  });

  await assert.rejects(
    () => validationService.validateSession('missing-session'),
    (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.statusCode, 404);
      assert.equal(error.errorCode, 'SESSION_NOT_FOUND');
      return true;
    }
  );
});
