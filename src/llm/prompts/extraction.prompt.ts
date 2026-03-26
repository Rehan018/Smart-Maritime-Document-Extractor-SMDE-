export const EXTRACTION_PROMPT_VERSION = 'phase-12-v1';

export const EXTRACTION_PROMPT_TEMPLATE = `
Extract structured data from the uploaded maritime document.

Return a single JSON object with this shape:
{
  "documentType": "string",
  "officerCategory": "DECK | ENGINE | BOTH | OTHER | UNKNOWN",
  "confidence": "LOW | MEDIUM | HIGH",
  "summary": "short summary",
  "holderName": "string | null",
  "nationality": "string | null",
  "documentNumber": "string | null",
  "issueDate": "YYYY-MM-DD | null",
  "expiryDate": "YYYY-MM-DD | null",
  "highestSeverity": "LOW | MEDIUM | HIGH | CRITICAL | null",
  "extractedData": {}
}

Rules:
- Return JSON only.
- Use null when a field is not visible or cannot be determined.
- Keep confidence conservative.
- Put document-specific fields inside extractedData.
`.trim();
