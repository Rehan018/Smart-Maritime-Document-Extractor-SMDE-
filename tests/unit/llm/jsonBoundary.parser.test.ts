import assert from 'node:assert/strict';
import test from 'node:test';

import { LLMParseError } from '../../../src/errors/llm.errors';
import { parseJsonObjectFromText } from '../../../src/llm/utils/json.parser';

test('parses JSON from a fenced json block', () => {
  const rawResponse = [
    'Here is the structured result:',
    '```json',
    '{',
    '  "documentType": "COC",',
    '  "confidence": "HIGH"',
    '}',
    '```',
  ].join('\n');

  const parsed = parseJsonObjectFromText<{ documentType: string; confidence: string }>(rawResponse);

  assert.deepEqual(parsed, {
    documentType: 'COC',
    confidence: 'HIGH',
  });
});

test('parses the largest balanced object when prose includes smaller JSON snippets', () => {
  const rawResponse = [
    'Use {"note":"example"} as a formatting reference.',
    'Actual result:',
    '{',
    '  "documentType": "COC",',
    '  "holderName": "Jane Doe",',
    '  "confidence": "MEDIUM"',
    '}',
  ].join('\n');

  const parsed = parseJsonObjectFromText<{
    documentType: string;
    holderName: string;
    confidence: string;
  }>(rawResponse);

  assert.deepEqual(parsed, {
    documentType: 'COC',
    holderName: 'Jane Doe',
    confidence: 'MEDIUM',
  });
});

test('ignores braces inside quoted strings while extracting the outer JSON object', () => {
  const rawResponse = [
    '```json',
    '{',
    '  "summary": "Name mismatch: {captain} vs {chief officer}",',
    '  "confidence": "LOW",',
    '  "details": {',
    '    "holderName": "Jane Doe"',
    '  }',
    '}',
    '```',
  ].join('\n');

  const parsed = parseJsonObjectFromText<{
    summary: string;
    confidence: string;
    details: { holderName: string };
  }>(rawResponse);

  assert.equal(parsed.summary, 'Name mismatch: {captain} vs {chief officer}');
  assert.equal(parsed.confidence, 'LOW');
  assert.deepEqual(parsed.details, {
    holderName: 'Jane Doe',
  });
});

test('extracts JSON from a generic code fence that also contains extra commentary', () => {
  const rawResponse = [
    '```text',
    'Result below:',
    '{',
    '  "documentType": "ENDORSEMENT",',
    '  "confidence": "HIGH"',
    '}',
    'Do not include anything else.',
    '```',
  ].join('\n');

  const parsed = parseJsonObjectFromText<{ documentType: string; confidence: string }>(rawResponse);

  assert.deepEqual(parsed, {
    documentType: 'ENDORSEMENT',
    confidence: 'HIGH',
  });
});

test('throws LLMParseError when no valid JSON object can be extracted', () => {
  assert.throws(
    () => parseJsonObjectFromText('The model replied with plain text only.'),
    (error: unknown) => {
      assert.ok(error instanceof LLMParseError);
      assert.equal(error.errorCode, 'LLM_JSON_PARSE_FAIL');
      return true;
    }
  );
});
