# API Reference: Smart Maritime Document Extractor

Base URL (local development): `http://localhost:2000/api`

This document details the request parameters, expected payloads, and responses for the core APIs.

---

## 1. System Health

### `GET /api/health`
Checks connectivity to the database, job queue, and configured LLM provider.

**Request:**
```bash
curl -X GET http://localhost:2000/api/health
```

**Response (200 OK):**
```json
{
  "status": "ok",
  "service": "smart-maritime-document-extractor",
  "environment": "development",
  "timestamp": "2026-03-25T13:00:00.000Z",
  "uptimeSeconds": 34.12,
  "dependencies": {
    "database": { "status": "up" },
    "llm": { "status": "up", "provider": "ollama" },
    "queue": { "status": "up" }
  }
}
```

---

## 2. Document Extraction

### `POST /api/extract`
Submits a document for data extraction. 

**Query Parameters:**
- `mode` (optional): Set to `sync` (default) or `async`. While sync blocks the request until processing is finished, async immediately returns a job ID to start background processing.

**Format A: JSON payload**
Supports base64 processing directly without multi-part boundaries.

```bash
curl -X POST "http://localhost:2000/api/extract?mode=async" \
  -H "Content-Type: application/json" \
  -d '{
    "document": "<BASE_64_STRING_WITHOUT_DATA_URI_PREFIX>",
    "fileName": "passport.jpg",
    "mimeType": "image/jpeg",
    "sessionId": "optional-session-id-123"
  }'
```

**Format B: Multipart Form**
Standard file upload pattern.

```bash
curl -X POST "http://localhost:2000/api/extract?mode=sync" \
  -H "Content-Type: multipart/form-data" \
  -F "document=@/path/to/your/document.pdf" \
  -F "sessionId=optional-session-id-123"
```

**Async Response (202 Accepted):**
```json
{
  "jobId": "cmn5q1wrh01ipbg8l...",
  "sessionId": "cmn5q1wr601ijbg8l..."
}
```

---

## 3. Job Polling

### `GET /api/jobs/:jobId`
Retrieves the processing status of a document submitted asynchronously.
States cycle through: `QUEUED` -> `PROCESSING` -> `COMPLETE` (or `FAILED`).

**Request:**
```bash
curl -X GET http://localhost:2000/api/jobs/cmn5q1wrh01ipbg8l...
```

**Response (200 OK - Processing):**
```json
{
  "jobId": "cmn5q1wrh01ipbg8l...",
  "status": "PROCESSING",
  "result": null
}
```

**Response (200 OK - Completed):**
```json
{
  "jobId": "cmn5q1wrh01ipbg8l...",
  "status": "COMPLETE",
  "result": {
    "documentId": "cmn5q1wrb01ilbg8l...",
    "extraction": {
      "documentType": "Certificate of Competency",
      "officerCategory": "DECK",
      "confidence": "HIGH",
      "extractedData": { }
    }
  }
}
```

---

## 4. Session Context

If a `sessionId` is not provided during extraction requests, the system generates a new one. To retrieve an entire packet of grouped documents under one ID, pass that ID here.

### `GET /api/sessions/:sessionId`
Lists all documents grouped in a session and their extraction states.

**Request:**
```bash
curl -X GET http://localhost:2000/api/sessions/cmn5q1wr601ijbg8lsonq53z7
```

**Response (200 OK):**
```json
{
  "sessionId": "cmn5q1wr601ijbg8lsonq53z7",
  "documents": [
    {
      "documentId": "cmn5q1wrb01ilbg8lz6tefsle",
      "fileName": "passport.jpg",
      "mimeType": "image/jpeg",
      "uploadedAt": "2026-03-25T07:28:13.847Z",
      "extraction": {
        "status": "SUCCESS",
        "documentType": "Passport",
        "officerCategory": "UNKNOWN",
        "confidence": "HIGH",
        "error": null
      }
    }
  ],
  "overallHealth": "OK"
}
```

---

## 5. Cross-Document Validation

### `POST /api/sessions/:sessionId/validate`
Executes configured validation rules against extracted data in a session. Use this to cross-reference constraints, such as ensuring passport nationalities match competency certificates.

**Request:**
```bash
curl -X POST http://localhost:2000/api/sessions/cmn5q1wr601ijbg8lsonq53z7/validate
```

**Response (200 OK):**
```json
{
  "sessionId": "cmn5q1wr...",
  "status": "FAILED",
  "decision": "REJECTED",
  "severity": "CRITICAL",
  "issues": [
    {
      "code": "MISSING_MANDATORY_DOC",
      "message": "Missing National ID or Passport",
      "severity": "HIGH"
    },
    {
      "code": "EXPIRED_DOCUMENT",
      "message": "Medical Certificate expired on 2025-01-01",
      "severity": "CRITICAL",
      "documentId": "cmn5oxyz..."
    }
  ]
}
```

---

## 6. Report Generation

### `GET /api/sessions/:sessionId/report`
Generates a localized summary containing the aggregated validation details and extraction payloads.

**Request:**
```bash
curl -X GET http://localhost:2000/api/sessions/cmn5q1wr601ijbg8lsonq53z7/report
```

**Response (200 OK):**
```json
{
  "sessionId": "cmn5q1wr601ijbg8l...",
  "generatedAt": "2026-03-25T07:40:59.816Z",
  "overallStatus": "OK",
  "summary": "The session documents appear consistent.",
  "documents": [
    {
      "documentId": "cmn5q1wrb01ilbg8lz6tefsle",
      "fileName": "passport.jpg",
      "status": "SUCCESS",
      "documentType": "Certificate of Competency",
      "confidence": "HIGH",
      "expiryDate": "2030-05-12T00:00:00.000Z"
    }
  ],
  "issues": [],
  "validation": {
    "passed": true,
    "decision": "APPROVED"
  }
}
```
