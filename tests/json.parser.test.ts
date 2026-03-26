import { describe, expect, it } from 'vitest';

import { parseJsonObjectFromText } from '../src/llm/utils/json.parser';

describe('parseJsonObjectFromText', () => {
  it('parses JSON inside markdown fences', () => {
    const parsed = parseJsonObjectFromText<{
      documentType: string;
      confidence: string;
    }>('```json\n{"documentType":"COC","confidence":"HIGH"}\n```');

    expect(parsed).toEqual({
      documentType: 'COC',
      confidence: 'HIGH',
    });
  });

  it('parses JSON surrounded by extra text', () => {
    const parsed = parseJsonObjectFromText<{
      summary: string;
      confidence: string;
    }>('Here is the result:\n{"summary":"ok","confidence":"MEDIUM"}\nThanks.');

    expect(parsed).toEqual({
      summary: 'ok',
      confidence: 'MEDIUM',
    });
  });

  it('throws on malformed trailing-comma JSON', () => {
    expect(() =>
      parseJsonObjectFromText('{"documentType":"COC","confidence":"HIGH",}')
    ).toThrow(/Failed to parse JSON/);
  });

  it('throws on completely invalid input', () => {
    expect(() => parseJsonObjectFromText('not json at all')).toThrow(/Failed to parse JSON/);
  });
});
