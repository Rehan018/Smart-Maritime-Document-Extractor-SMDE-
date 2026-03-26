import assert from 'node:assert/strict';
import test from 'node:test';

import { LLMParseError } from '../../../src/errors/llm.errors';
import { LLMService } from '../../../src/llm/llm.service';
import { LLMExtractInput, LLMProviderOutput, LLMTextInput } from '../../../src/llm/llm.types';
import { LLMProvider } from '../../../src/llm/providers/base.provider';

class FakeLLMProvider implements LLMProvider {
  readonly calls: LLMExtractInput[] = [];
  readonly textCalls: LLMTextInput[] = [];

  constructor(private readonly responses: string[]) {}

  async extractDocument(input: LLMExtractInput): Promise<LLMProviderOutput> {
    this.calls.push(input);

    const nextResponse = this.responses.shift();

    if (nextResponse === undefined) {
      throw new Error('No fake LLM response configured.');
    }

    return {
      rawResponse: nextResponse,
      provider: 'fake',
      model: 'fake-model',
    };
  }

  async generateText(input: LLMTextInput): Promise<LLMProviderOutput> {
    this.textCalls.push(input);

    const nextResponse = this.responses.shift();

    if (nextResponse === undefined) {
      throw new Error('No fake LLM response configured.');
    }

    return {
      rawResponse: nextResponse,
      provider: 'fake',
      model: 'fake-model',
    };
  }
}

const baseInput = {
  base64Content: 'ZmFrZQ==',
  mimeType: 'application/pdf',
  fileName: 'sample.pdf',
  prompt: 'extract',
};

test('repairs trailing-comma JSON once and preserves the original raw response', async () => {
  const provider = new FakeLLMProvider([
    'Here is the result:\n```json\n{ "documentType": "COC", "confidence": "HIGH", }\n```',
    '{"documentType":"COC","confidence":"HIGH","extractedData":{"holderName":"John"}}',
  ]);
  const llmService = new LLMService(provider);

  const result = await llmService.extractDocument(baseInput);

  assert.equal(provider.calls.length, 1);
  assert.equal(provider.textCalls.length, 1);
  assert.match(provider.textCalls[0].prompt, /Fix the JSON and return ONLY valid JSON/i);
  assert.equal(result.repaired, true);
  assert.equal(
    result.initialRawResponse,
    [
      'Original response:',
      'Here is the result:\n```json\n{ "documentType": "COC", "confidence": "HIGH", }\n```',
      'Repair response:',
      '{"documentType":"COC","confidence":"HIGH","extractedData":{"holderName":"John"}}',
    ].join('\n\n')
  );
  assert.equal(result.finalRawResponse, result.rawResponse);
  assert.equal(result.parsed.documentType, 'COC');
});

test('throws LLMParseError when the repair retry still does not return valid JSON', async () => {
  const provider = new FakeLLMProvider([
    '```json\n{ "documentType": "COC", }\n```',
    'still not valid json {',
  ]);
  const llmService = new LLMService(provider);

  await assert.rejects(
    () => llmService.extractDocument(baseInput),
    (error: unknown) => {
      assert.ok(error instanceof LLMParseError);
      assert.equal(error.errorCode, 'LLM_JSON_PARSE_FAIL');
      assert.match(error.rawResponse ?? '', /Original response:/);
      assert.match(error.rawResponse ?? '', /Repair response:/);
      return true;
    }
  );
});
