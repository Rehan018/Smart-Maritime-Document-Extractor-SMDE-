export const REPAIR_PROMPT_TEMPLATE = `
You are given an invalid JSON response.

Fix the JSON and return ONLY valid JSON.

Do NOT add explanation.

Invalid JSON:
{{rawResponse}}
`.trim();
