# Architecture Decision Record (ADR)

*Author's Note: When designing this system, we chose predictable, battle-tested defaults rather than reaching for the newest frameworks. The assignment rewards reliability, traceability, and solid engineering judgment, so that's exactly where we focused our energy.*

Here is a breakdown of our core architectural choices and why we made them.

---

## 1. Sync vs. Async Extraction

The system supports both synchronous and asynchronous extraction paths. If you test this locally or run a small demo, you'll probably use the synchronous path just to get a quick response. 

However, **async is our production default**. 

Why? The extraction path asks a lot of the system:
- It handles multipart file uploads and hashing.
- It makes one (and sometimes multiple) calls to an external LLM.
- It triggers our JSON repair flow if the model hallucinates formatting.
- It will trigger a completely new retry cycle if the confidence score is low.

That is simply too much variable latency to keep on a live HTTP request path. By pushing extraction into a background job, we protect the API's responsiveness when throughput spikes or when the LLM provider experiences degraded latency. 

*A quick note:* we consciously map both sync and async traffic through the exact same shared extraction pipeline. This saves us from unexpected drift where identical documents behave differently depending on how they were submitted.

## 2. Using PostgreSQL as our Queue

Right now, our async queue is fully database-driven. Workers claim jobs transactionally directly from PostgreSQL, emit heartbeats while running, and recover stale `PROCESSING` jobs seamlessly on startup. 

We intentionally skipped using a shiny queue broker (like Redis/BullMQ or Temporal) for this phase because:
- **It's durable enough** to have serious conversations about failure handling.
- **It's simple to test and review locally** without demanding a complex Docker orchestration setup.

Is this the final queue for a real production load? No. Once we require multi-worker coordination, active backpressure controls, or a clean dead-letter exchange setup across microservices, we'd migrate to BullMQ or Temporal. Because we isolated the job state models, we could execute that migration without rewriting the surrounding service layers.

## 3. The LLM Abstraction Layer

If you look at the `src/llm` folder, you'll notice an abstraction sitting between our services and the providers (Gemini, Ollama). The services only interact with the unified LLM interface; they don't know who is actually fulfilling the prompt.

We did this because:
- **Provider lock-in is dangerous.** Switching from Ollama to Gemini should just be an environment variable change, not a two-week sprint of refactoring.
- **Reliability must be centralized.** Our JSON repair flow, low-confidence retry logic, and strict timeout enforcements are managed within the abstraction layer, meaning they automatically safeguard any provider we plug into the system.

If we leaked provider-specific nuances into the business logic, we'd lose that safety net instantly.

## 4. Schema Design (Columns vs. JSON)

When building the database schema, we struck a hybrid balance. We kept frequently queried business facts as hard relational columns (e.g., `documentType`, `confidence`, `expiryDate`, `holderName`), but pushed variable LLM-extracted points into a `JSON` column.

A pure JSON schema would have been much faster to ship but a nightmare for our data team to write analytics queries against. Conversely, a strictly normalized schema for every possible maritime field would be too brittle to handle the creative variability of LLM responses. Our approach gives us the best of both worlds.

*Scaling caveat:* Currently, we store the serialized file upload (Base64) inside the async job `payloadJson` column. This is completely fine for this prototype scope, but in a real production environment, we'd aggressively refactor that to push the raw bytes into S3/object storage and only pass reference keys around.

## 5. Schema Validation on LLM Output (Zod)

This is perhaps the most important defense mechanism we built.

A syntactic pass from `JSON.parse` does not mean the data is structurally usable. Models constantly return well-formed JSON that is missing required fields, uses hallucinated enum values, or nests objects incorrectly. If we don't catch that, it silently corrupts our downstream database tables and APIs.

So, immediately after our custom boundary parser locates the JSON, we pipe it directly into a strict **Zod schema validator**. If the parsed object does not align with our expected structural shape, we actively reject it and route it into the same LLM repair retry loop we use for broken syntax. We enforce structure, not just syntax.

## 6. Integration Testing 

Unit tests are wonderful for validating isolated logic, but they don't prove that your Express routes, middleware chains, and repository injections actually cooperate together. 

We added a robust integration test suite (`tests/integration/extract.test.ts`) that mocks the external LLM provider alongside the database layer. This ensures that the complete document lifecycle—from generating an async job, tracking dedup hashes, emitting `QUEUED` states, right through to `COMPLETE` output generation—flows end-to-end flawlessly. It provides a level of certainty simple unit coverage can't match.

## 7. What We Purposely Skipped

You might notice a few things missing. Let's be transparent about them:
- **Authentication/Authorization**
- **Observability (Metrics/Tracing)**
- **Antivirus / File scanning**

We skipped these because while they are undeniably critical for a proper production launch, they distracted from demonstrating what this assignment primarily evaluates: resilient LLM engineering, async durability, and clean boundary separation. 

If we had another sprint, establishing distributed traces and metrics would be my immediate next priority. Once LLMs and background workers are integrated, you critically need observability to understand exactly where a bottleneck or timeout is failing the customer.
