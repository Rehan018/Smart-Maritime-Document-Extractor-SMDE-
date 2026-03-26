import { LLMParseError } from '../../errors/llm.errors';

interface JsonCandidate {
  value: string;
  priority: number;
  order: number;
}

interface CodeFenceMatch {
  body: string;
  language: string | null;
}

const CODE_FENCE_PATTERN = /```([a-zA-Z0-9_-]+)?\s*([\s\S]*?)```/g;

const getCodeFenceMatches = (value: string): CodeFenceMatch[] => {
  const matches: CodeFenceMatch[] = [];
  let match: RegExpExecArray | null = CODE_FENCE_PATTERN.exec(value);

  while (match) {
    matches.push({
      language: match[1]?.trim().toLowerCase() ?? null,
      body: match[2]?.trim() ?? '',
    });

    match = CODE_FENCE_PATTERN.exec(value);
  }

  CODE_FENCE_PATTERN.lastIndex = 0;

  return matches.filter((item) => item.body.length > 0);
};

const sortByLengthDescending = (values: string[]): string[] => {
  return [...values].sort((left, right) => right.length - left.length);
};

const extractBalancedJsonObjects = (value: string): string[] => {
  const candidates: string[] = [];

  for (let start = 0; start < value.length; start += 1) {
    if (value[start] !== '{') {
      continue;
    }

    const stack: string[] = ['}'];
    let inString = false;
    let escaped = false;

    for (let cursor = start + 1; cursor < value.length; cursor += 1) {
      const character = value[cursor];

      if (inString) {
        if (escaped) {
          escaped = false;
          continue;
        }

        if (character === '\\') {
          escaped = true;
          continue;
        }

        if (character === '"') {
          inString = false;
        }

        continue;
      }

      if (character === '"') {
        inString = true;
        continue;
      }

      if (character === '{') {
        stack.push('}');
        continue;
      }

      if (character === '[') {
        stack.push(']');
        continue;
      }

      if (character !== '}' && character !== ']') {
        continue;
      }

      if (stack.at(-1) !== character) {
        break;
      }

      stack.pop();

      if (stack.length === 0) {
        candidates.push(value.slice(start, cursor + 1).trim());
        break;
      }
    }
  }

  return sortByLengthDescending(candidates);
};

const buildCandidateQueue = (value: string): JsonCandidate[] => {
  const candidates: JsonCandidate[] = [];

  const pushCandidate = (candidate: string, priority: number) => {
    const normalized = candidate.trim();

    if (normalized.length === 0) {
      return;
    }

    candidates.push({
      value: normalized,
      priority,
      order: candidates.length,
    });
  };

  const codeFences = getCodeFenceMatches(value);
  const jsonFences = codeFences.filter((item) => item.language === 'json');
  const genericFences = codeFences.filter((item) => item.language !== 'json');

  for (const fence of jsonFences) {
    for (const candidate of extractBalancedJsonObjects(fence.body)) {
      pushCandidate(candidate, 400 + candidate.length);
    }

    pushCandidate(fence.body, 300 + fence.body.length);
  }

  for (const fence of genericFences) {
    for (const candidate of extractBalancedJsonObjects(fence.body)) {
      pushCandidate(candidate, 250 + candidate.length);
    }

    pushCandidate(fence.body, 150 + fence.body.length);
  }

  for (const candidate of extractBalancedJsonObjects(value)) {
    pushCandidate(candidate, 100 + candidate.length);
  }

  pushCandidate(value, 0);

  return candidates
    .filter(
      (candidate, index, allCandidates) =>
        allCandidates.findIndex((item) => item.value === candidate.value) === index
    )
    .sort((left, right) => right.priority - left.priority || left.order - right.order);
};

const isJsonObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
};

const tryParse = <T extends Record<string, unknown>>(candidate: string): T | null => {
  try {
    const parsed = JSON.parse(candidate) as unknown;

    return isJsonObject(parsed) ? (parsed as T) : null;
  } catch {
    return null;
  }
};

export const parseJsonObjectFromText = <T extends Record<string, unknown>>(rawResponse: string): T => {
  const trimmedResponse = rawResponse.trim();
  const candidates = buildCandidateQueue(trimmedResponse);

  for (const candidate of candidates) {
    const parsed = tryParse<T>(candidate.value);

    if (parsed) {
      return parsed;
    }
  }

  throw new LLMParseError('Failed to parse JSON from LLM response.', {
    rawResponse,
  });
};
