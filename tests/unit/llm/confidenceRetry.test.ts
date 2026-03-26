import assert from 'node:assert/strict';
import test from 'node:test';

import { LLMService } from '../../../src/llm/llm.service';
import { LLMExtractInput, LLMProviderOutput, LLMTextInput } from '../../../src/llm/llm.types';
import { LLMProvider } from '../../../src/llm/providers/base.provider';

class FakeLLMProvider implements LLMProvider {
  readonly calls: LLMExtractInput[] = [];
  readonly textCalls: LLMTextInput[] = [];

  constructor(private readonly responses: string[]) {}

  async extractDocument(input: LLMExtractInput): Promise<LLMProviderOutput> {
    this.calls.push(input);

    const response = this.responses.shift();

    if (response === undefined) {
      throw new Error('No fake LLM response configured.');
    }

    return {
      rawResponse: response,
      provider: 'fake',
      model: 'fake-model',
    };
  }

  async generateText(input: LLMTextInput): Promise<LLMProviderOutput> {
    this.textCalls.push(input);

    const response = this.responses.shift();

    if (response === undefined) {
      throw new Error('No fake LLM response configured.');
    }

    return {
      rawResponse: response,
      provider: 'fake',
      model: 'fake-model',
    };
  }

  async checkHealth(): Promise<boolean> {
    return true;
  }
}

const baseInput = {
  base64Content: 'ZmFrZQ==',
  mimeType: 'application/pdf',
  fileName: 'sample.pdf',
  prompt: 'extract prompt',
};

test('retries once when confidence is LOW and keeps the better retry result', async () => {
  const provider = new FakeLLMProvider([
    '{"documentType":"OTHER","confidence":"LOW","extractedData":{}}',
    '{"documentType":"COC","confidence":"MEDIUM","extractedData":{"rank":"Chief Officer"}}',
  ]);
  const llmService = new LLMService(provider);

  const result = await llmService.extractDocument(baseInput);

  assert.equal(provider.calls.length, 2);
  assert.match(provider.calls[1].prompt, /The previous extraction had LOW confidence/i);
  assert.match(provider.calls[1].prompt, /File name: sample\.pdf/i);
  assert.match(provider.calls[1].prompt, /MIME type: application\/pdf/i);
  assert.equal(result.retried, true);
  assert.equal(result.confidence, 'MEDIUM');
  assert.equal(result.parsed.documentType, 'COC');
  assert.equal(
    result.initialRawResponse,
    '{"documentType":"OTHER","confidence":"LOW","extractedData":{}}'
  );
  assert.equal(
    result.retryRawResponse,
    '{"documentType":"COC","confidence":"MEDIUM","extractedData":{"rank":"Chief Officer"}}'
  );
  assert.equal(result.finalRawResponse, result.retryRawResponse);
  assert.match(result.rawResponse, /Initial attempt:/);
  assert.match(result.rawResponse, /Retry attempt:/);
});

test('keeps the original result when retry confidence is still LOW', async () => {
  const provider = new FakeLLMProvider([
    '{"documentType":"OTHER","confidence":"LOW","extractedData":{}}',
    '{"documentType":"COC","confidence":"LOW","extractedData":{"rank":"Chief Officer"}}',
  ]);
  const llmService = new LLMService(provider);

  const result = await llmService.extractDocument(baseInput);

  assert.equal(provider.calls.length, 2);
  assert.equal(result.retried, true);
  assert.equal(result.confidence, 'LOW');
  assert.equal(result.parsed.documentType, 'OTHER');
  assert.equal(result.finalRawResponse, result.initialRawResponse);
  assert.equal(
    result.retryRawResponse,
    '{"documentType":"COC","confidence":"LOW","extractedData":{"rank":"Chief Officer"}}'
  );
});

test('does not retry when confidence is MEDIUM', async () => {
  const provider = new FakeLLMProvider([
    '{"documentType":"COC","confidence":"MEDIUM","extractedData":{}}',
  ]);
  const llmService = new LLMService(provider);

  const result = await llmService.extractDocument(baseInput);

  assert.equal(provider.calls.length, 1);
  assert.equal(result.retried, false);
  assert.equal(result.confidence, 'MEDIUM');
});

test('does not retry when confidence is HIGH', async () => {
  const provider = new FakeLLMProvider([
    '{"documentType":"COC","confidence":"HIGH","extractedData":{}}',
  ]);
  const llmService = new LLMService(provider);

  const result = await llmService.extractDocument(baseInput);

  assert.equal(provider.calls.length, 1);
  assert.equal(result.retried, false);
  assert.equal(result.confidence, 'HIGH');
});
