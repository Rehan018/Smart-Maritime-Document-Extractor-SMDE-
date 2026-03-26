# Code Review

*Hey team, thanks for putting this PR together so quickly! Getting the happy path working like this is a great start. I see where you’re going, but before we merge this into the main branch, there are some real operational risks we need to handle together.*

*The biggest assumption this code makes is that our underlying LLM will always answer quickly, reliably, and perfectly formatted. Unfortunately, in production, LLMs are chaotic. We need to brace our backend for that reality.*

Here is a summary of the major improvements we need to tackle in the next revision:

---

## 1. Secrets Are Hardcoded 
Currently, the LLM API key sits directly in the code. This is an immediate security risk—if this code merges, anyone with read access to our repository (or our artifacts) has our API key. It makes rotating a compromised key extremely painful.
**Action:** Let's move this into a `.env` configuration loop, read it securely at startup, and fail-fast if it’s missing.

## 2. Defaulting to Claude Opus is an Expensive Trap
Starting with the most premium reasoning model (like Opus) for a basic extraction task is a great way to build a demo that we literally can't afford to run in production at scale. 
**Action:** For simple structured extraction, let’s configure the system to default to a faster, cheaper model (like Gemini Flash or an OSS Llama 3 variant). We should reserve premium reasoning cycles only for the hardest classification tasks. 

## 3. We're Missing Timeout Controls
Right now, the PR calls the provider and waits indefinitely for a response. If the provider hangs, our HTTP requests will hang, our background workers will get stuck in `PROCESSING`, and our caller-facing latency will spike unexpectedly. 
**Action:** We need to wrap all LLM network calls with a strict timeout (e.g., using `AbortController` + `Promise.race`) and design a clear failure path for timeout errors.

## 4. Raw JSON Parsing is Unsafe
The current parsing code assumes `response.body` is entirely valid JSON right out of the gate. In reality, models love to prefix responses with “Here is the JSON you asked for:” and wrap it in Markdown fences. If we blindly call `JSON.parse` on that, the application crashes.
**Action:** We need to implement a boundary-aware JSON extraction utility. It should scan the raw response text, locate the boundaries (like triple backticks or the outermost `{}`), and pull *only* the JSON block before parsing it.

## 5. There is No Retry Logic for Failures
Right now, a single hallucinated trailing comma from the model crashes the entire extraction request permanently. That means innocent model formatting mistakes become hard customer-facing failures.
**Action:** We should implement a dedicated repair-retry loop for invalid JSON. Catch the parsing failure, preserve the raw prompt, and ask the model to fix its syntax. Adding even one retry attempt dramatically increases the reliability ceiling.

## 6. Uploaded Files Are Risking PII Exposure
The PR saves identity and certification documents (which may contain names, passport numbers, and faces) straight to the local disk. Local storage introduces complicated retention policies, access control headaches, and cleanup risks.
**Action:** Let's avoid touching the local disk entirely. For this scope, handle everything in-memory (`Buffer`) during processing. If we need durability later, we'll configure proper S3/object storage and manage the keys systematically.

## 7. We Must Validate the Extracted JSON Structure
Even if `JSON.parse` succeeds without crashing, that doesn't mean the LLM actually satisfied our expected data schema. We might be missing crucial keys or given `null` instead of an empty array.
**Action:** We need to validate the parsed JSON object against a strict schema definition (using something like Zod) before we persist it into the database or serve it to the API. If the schema rejects the shape, it should trigger the same repair logic as a syntax error.

---

### *A Quick Mentorship Note on LLM Integrations:*

When working with GenAI backends, you have to treat the model like an unreliable, untrusted external microservice. 

If we assume “model output = clean application payload,” our logs will fill up with inexplicable crashes. 
Instead, we should always adopt this defensive pattern:
1. **Capture** the raw response string as an audit trail.
2. **Extract** the boundary of the JSON structure specifically.
3. **Parse** the structure safely.
4. **Validate** the shape and types of the output using schema tools.
5. **Retry** once dynamically if either parsing or validation fails.

It requires a little more upfront boilerplate, but it immediately turns a fragile, chaotic integration into a robust, predictable system that you can actually sleep through on-call.

Let’s chat if any of these points don't make sense, and we can pair up to implement the retry logic! I wouldn't merge this as-is, but we're incredibly close!
