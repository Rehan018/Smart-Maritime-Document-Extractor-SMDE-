# Smart Maritime Document Extractor (SMDE)

*Welcome! If you're here to review or collaborate on this backend service, you're in the right place. SMDE is designed to take unstructured maritime documents (passports, medical clearances, certificates of competency), extract the messy reality of their data using an LLM, and turn it into predictable, strongly-typed JSON.* 

*We built this to be boring, durable, and highly traceable rather than chasing the absolute bleeding edge of GenAI frameworks. Let's walk through how it works.*

---

## 🏗️ The Architecture

At a high level, the application takes an uploaded document, parses it asynchronously (or synchronously if you prefer!), deduplicates it locally so we don't pay the LLM for the same scan twice, and automatically maps it to a database session for cross-document validation.

```text
client 
  -> Express routes (Rate-limited, UUID-tagged)
    -> controllers (Zod-validated inputs)
      -> services (Core Business Logic)
        -> repositories (Clean DB abstractions)
          -> Prisma 
            -> PostgreSQL (Durable state)
```

### The Async Journey
If you send a `POST /extract?mode=async` (which is what we recommend for production), this happens:
1. We compute a SHA-256 hash of the payload.
2. We write the document and an empty `PENDING` extraction to Postgres alongside a queued `Job`.
3. We immediately return a `202 Accepted` to the client.
4. Our DB-driven worker claims the job transactionally.
5. The shared LLM extraction pipeline runs.
6. The client simply polls `GET /jobs/:jobId` to retrieve the final compiled JSON.

---

## 🚀 Quick Start (Up in < 5 Minutes)

You don't need a sprawling microservice ecosystem to run this locally.

**1. Copy the environment configuration:**
```bash
cp .env.example .env
```
*(Never commit `.env`! We use `.env.example` as a safe template.)*

**2. Spin up Postgres:**
We rely on Docker to keep your local environment clean.
```bash
docker compose up -d postgres
```

**3. Install the dependencies:**
```bash
npm install
```

**4. Generate the database client and apply our schema migrations:**
```bash
npm run prisma:generate
npm run prisma:deploy
```

**5. Start the backend:**
```bash
npm run dev
```
You're live! The API defaults to `http://localhost:8080/api`.

---

## ⚙️ Environment Configuration & LLMs

We require a few core environment variables to boot safely:
- `PORT` and `DATABASE_URL`
- `LLM_PROVIDER`, `LLM_MODEL`, and `LLM_API_KEY` (if using a hosted model like Gemini)

### Switching Providers (Because Lock-in is Bad)

We built an abstraction layer in `src/llm` so our services never know if they are talking to OpenAI, Gemini, or a local Llama. Switching providers is literally just an environment configuration change.

**For local Ollama testing:**
```bash
LLM_PROVIDER=ollama
LLM_MODEL=gpt-oss:20b
OLLAMA_BASE_URL=https://ollama.merai.app
```

**For Gemini production testing:**
```bash
LLM_PROVIDER=gemini
LLM_MODEL=gemini-2.5-flash
LLM_API_KEY=your-api-key
```

---

## 🛡️ LLM Reliability (How we survive hallucination)

LLM output is inherently unpredictable. If we assume the model will always return perfect JSON on the first try, the application will catch fire quickly.

To prevent this, our extraction pipeline deploys a four-layer defense mechanism:

1. **JSON Boundary Extraction:** Models love to wrap JSON inside Markdown code fences. We parse the raw string response explicitly looking for balanced brackets or `json` blocks, actively stripping away conversational filler before we even try to parse.
2. **Schema Validation (Zod):** Syntactically valid JSON might still be functionally useless (e.g., passing a string when we need an array). We enforce a strict Zod schema immediately. If the structure breaks, we reject it.
3. **The Repair Retry:** If either `JSON.parse` or our Zod schema fails, we don't throw an error to the user. Instead, we take the raw failed response, package it into a dedicated repair prompt, and ask the model to fix its structural syntax. *We successfully recover a significant percentage of failures automatically this way.*
4. **The Low-Confidence Retry:** If the LLM successfully parses the document but reports a `LOW` internal confidence score, our pipeline triggers a secondary extraction attempt using a heavily focused retry prompt. We compare both passes and keep the higher-confidence result.

Finally, every LLM network call is wrapped in a strict timeout (`AbortController` + `Promise.race`) because hanging sockets take down servers.

---

## 📡 The API Surface

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Startup readiness and DB health probes |
| `POST` | `/api/extract?mode=sync` | Immediate synchronous extraction |
| `POST` | `/api/extract?mode=async` | Enqueues a heavy extraction job securely |
| `GET` | `/api/jobs/:jobId` | Poll async job states (`QUEUED`, `PROCESSING`, `FAILED`, `COMPLETE`) |
| `GET` | `/api/sessions/:sessionId` | Retrieve a summary of all documents in a session |
| `POST` | `/api/sessions/:sessionId/validate` | Have the LLM analyze cross-document discrepancies (e.g., mismatching names across a Passport and a COC) |
| `GET` | `/api/sessions/:sessionId/report` | Retrieve the final generated cross-document analytics report |

*A quick note on deduplication:* If you upload identical files within the same session, we will gracefully catch the `sha256Hash` match, skip the LLM entirely, return the cached Database result, and inject an `X-Deduplicated: true` header onto the response.

---

## 🧪 Testing Strategy

Since we have async queue workers and LLMs in play, unit tests alone aren't enough to prove the system works.

**Run the full ladder:**
```bash
npm run test
npm run test:integration
```

- `npm run test:unit` — Tests our individual business services, error mappers, and utility functions using NodeJS native testing wrappers.
- `npm run test:parser` — A heavily focused Vitest suite that ensures our JSON boundary extractor can survive the wildest formatting hallucinations models can throw at us.
- `npm run test:integration` — Proves the database correctly handles `QUEUE` -> `COMPLETE` job transitions, dedups uploaded SHAs via our mock LLM injection, and successfully navigates sync/async pipeline wiring. (57 tests passing in total).

## 📚 Deep Dives

If you want to understand the exact trade-offs we made (like why we chose PostgreSQL as a queue over Redis), or if you want to see exactly what our LLM extraction payloads look like, check these out:
- [`ADR.md`](ADR.md) - Architecture Decision Record
- [`CODE_REVIEW.md`](CODE_REVIEW.md) - Our thoughts on making integrations production-safe
- [`docs/EXAMPLE_REPORTS.md`](docs/EXAMPLE_REPORTS.md) - Human-readable breakdowns of our API JSON payloads
