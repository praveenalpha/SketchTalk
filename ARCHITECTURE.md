# SketchTalk — Architecture Design

**Status:** Architecture review draft  
**Date:** November 28, 2026  
**Scope:** Public web MVP  
**Related documents:** [PRD](./PRD.md) · [Database Design](./DATABASE_DESIGN.md) · [API Contracts](./API_CONTRACTS.md) · [Architecture Options](./ARCHITECTURE_OPTIONS.md) · [Pipeline and Feasibility Spike](./PIPELINE_AND_FEASIBILITY.md) · [Phase 5 Decision Record](./PHASE5_DECISIONS.md) · [Love-story sample and storyboard](./samples/love-story/storyboard.md)

## 1. Architecture summary

Build a web application that saves each user's written brief and editable video plan, uses hosted AI for advisory review and plan drafting, and generates the approved plan in an asynchronous backend job. Store project data separately from video files. Keep the rendering input declarative and constrained so the model cannot submit executable code to the renderer.

### Proposed MVP stack

| Concern | Proposed choice | Decision status |
| --- | --- | --- |
| Web client | React + TypeScript + Vite | Proposed; good fit for the signed-in dashboard and staged editor |
| Static web hosting | Cloudflare Pages | Selected for staging and production; separate Pages projects and environment variables |
| Authentication | Firebase Authentication with Google sign-in | Selected for MVP |
| Project and job records | Cloud Firestore | Selected for MVP; one owner-scoped document model |
| Backend API | Node.js + TypeScript on Google Cloud Run | Selected; deploy in `asia-south1` with the Firestore environment |
| AI brief review | Gemini 2.5 Flash-Lite Developer API on paid service, server only | Selected for MVP; local deterministic mock remains default until explicitly enabled |
| AI plan generation | `PlanGenerator` with deterministic local mock default and Gemini 2.5 Flash-Lite opt-in | Implemented behind independent paid-service acknowledgement and daily quotas; live calls remain disabled by default |
| Narration | Replaceable server-side TTS adapter; compare Google Cloud TTS and ElevenLabs | Candidate; listening, API voice availability, terms, data handling, and actual cost comparison pending |
| Async work dispatch | Cloud Tasks calling a private Cloud Run generation worker | Selected for deployment; bounded retry and scheduled outbox recovery are implemented |
| Scene animation and MP4 render | Versioned scene JSON → Motion Canvas or SVG/Canvas renderer → FFmpeg | Renderer remains a spike decision |
| Video storage | Private Cloudflare R2 bucket with short-lived signed URLs | Proposed for egress economics; Google Cloud Storage is the simpler same-cloud alternative |
| Monitoring | Cloud Logging and Cloud Monitoring log-match alert policies | Implemented in repository; notification channels and runtime delivery remain environment setup |

This is a modular monolith for product behavior plus one isolated background worker. It avoids separate microservices for accounts, scripts, and projects while keeping the expensive and long-running video process out of web requests.

## 2. Design goals and constraints

- Preserve the PRD's user-approved script and scene outline gate before video generation.
- Support 30, 60, and 90-second outputs in one default 16:9 animated-diagram style.
- Produce an MP4 at 1280 × 720 and 24 fps for the initial implementation.
- Provide English narration, initially with an Indian-English and American-English voice choice if the selected provider supports both.
- Keep saved projects recoverable and private; let the user delete the video artifact without deleting the project or plan.
- Track AI, TTS, render, storage, and delivery costs; enforce configurable account limits.
- Treat model review as advisory, not verified fact-checking.
- Use browser recording only as a visual prototype. The public product uses server-side generation for consistent MP4 output and dependable audio/captions.

## 3. High-level component diagram

```mermaid
flowchart LR
    U[User browser] --> WEB[React + TypeScript web app]
    WEB -->|Firebase ID token| API[Node API on Cloud Run]
    WEB -->|Google sign-in| AUTH[Firebase Authentication]
    API --> DB[(Firestore)]
    API --> LLM[Gemini API]
    API --> TASKS[Cloud Tasks]
    TASKS -->|OIDC-authenticated task| WORKER[Private generation worker on Cloud Run]
    WORKER --> DB
    WORKER --> TTS[Replaceable TTS adapter: Google or ElevenLabs]
    WORKER --> RENDER[Scene renderer + FFmpeg]
    WORKER --> STORE[(Private object storage)]
    API --> STORE
    WEB -->|short-lived signed preview/download URL| STORE
```

### Trust boundaries

- The browser is untrusted. Validate all submitted text, identifiers, duration values, scene edits, and requested operations on the server.
- Firebase Authentication proves the caller's identity. The API verifies the Firebase ID token and applies project-owner checks to every request.
- AI output is untrusted data. Parse it against strict schemas, validate limits, and reject unsupported scene types or values before saving/rendering.
- The queue and worker are internal services. Cloud Tasks should call the worker with service identity/OIDC authentication; the worker should not be public.
- Provider API keys and storage credentials stay in server-side secret configuration and never enter browser bundles, Firestore documents, or logs.
- Video object storage is private. Downloads use short-lived signed URLs after owner authorization.

## 4. Component responsibilities

### 4.1 Web client

Responsibilities:

- Google sign-in and sign-out.
- Project dashboard and create/edit/delete project UI.
- Staged workflow: Description → Review → Plan → Approval → Generation → Result.
- Show review suggestions distinctly from user text; allow accepting/dismissing and rerunning review.
- Edit script and scene outline, show duration estimate, and capture explicit approval.
- Poll or subscribe to generation status; preview video and request an authorized download URL.

The client stores no provider secrets and does not render the production video. Unsaved form state may be held locally, but persisted project state remains authoritative on the server.

### 4.2 API service

Responsibilities:

- Verify Firebase ID tokens and authorize the owner for every project/action.
- Validate and persist project/plan versions.
- Call AI provider for brief review and script/scene plan generation.
- Enforce model input/output limits, per-user quotas, duration constraints, and generation idempotency.
- Create generation jobs and enqueue worker tasks.
- Create signed preview/download URLs only after checking the owner's project.
- Record provider usage and non-sensitive operational events.

Keep provider-specific calls behind small interfaces (`BriefReviewer`, `PlanGenerator`, `SpeechSynthesizer`, `VideoRenderer`, `MediaStore`). Do not add a large plugin framework in the MVP.

### 4.3 AI provider adapter

Responsibilities:

- Request strict JSON for review results and plan generation.
- Attach a schema version and provider/model identifier to each result.
- Enforce token and text size caps before calls.
- Count input/output usage and attach estimated cost to a project/generation record.
- Set explicit timeouts and map provider errors to retryable/non-retryable application errors.
- Avoid sending account/profile data; send only the brief and necessary plan context.

The model may suggest likely accuracy concerns but cannot claim authoritative validation. Do not add source-grounded fact checking to the MVP; that would need retrieval/search, citations, and a separate cost/quality design.

### 4.4 Generation worker

The worker runs one generation job at a time per task:

1. Load the project, approved plan version, and job by IDs from the task payload.
2. Confirm the plan is still approved and its version/hash matches the queued job.
3. Update job stage to `generating_audio`.
4. Generate narration per scene or per narration segment, then store temporary audio output.
5. Update stage to `rendering_scenes`; translate only supported scene schema into animation instructions.
6. Render scene frames/segments; derive final scene timings from actual audio duration where possible.
7. Update stage to `assembling`; combine video, narration, and burned-in captions into H.264/AAC MP4 using an FFmpeg build with reviewed licensing/configuration.
8. Verify output dimensions, duration, tracks, and non-zero file size.
9. Upload the MP4 to private object storage, save artifact metadata, mark the job `ready`, and remove temporary files.
10. On failure, persist a safe error code and stage; allow retry from the last reusable successful stage when plan hash and voice settings have not changed.

Set a bounded worker timeout and concurrency. If a real 90-second render exceeds the Cloud Tasks/Cloud Run request path or memory ceiling, switch the renderer to Cloud Run Jobs; do not add that extra orchestration until the benchmark requires it.

## 5. End-to-end request flows

### 5.1 Create project and review brief

1. User signs in with Google via Firebase Auth.
2. Client obtains a Firebase ID token and sends it as a bearer token to the API.
3. API verifies the token, applies rate limits, creates the project under the authenticated UID, and validates title, text, duration, and locale.
4. For review, API stores a `reviewing` operation, invokes the model, validates the returned JSON, and saves review findings tied to the exact brief revision.
5. The client displays suggestions and permits the user to edit, accept, dismiss, or rerun.

### 5.2 Draft and approve a plan

1. User requests a plan for the current brief revision.
2. API asks the model for narration plus an ordered scene list with timing and visual specifications.
3. API validates scene count, supported shapes/components, text length, timing sum, and estimated duration; invalid output gets one bounded repair attempt, then a recoverable error.
4. API stores the draft as a new immutable plan version; client edits create another version.
5. Approval binds to the plan version/hash. Any subsequent edit clears approval and requires approval again.

### 5.3 Generate video

1. Client sends `POST /projects/{projectId}/generations` with approved plan ID and an idempotency key.
2. API validates owner, plan approval, duration, quota, and no conflicting in-progress job. In one Firestore transaction, it creates a `queued` generation record.
3. API enqueues a Cloud Task containing only project ID and generation ID (no prompt text, narration, or user PII).
4. Cloud Tasks invokes a private worker endpoint with OIDC authentication.
5. Worker performs TTS, render, assembly, verification, and storage upload. It updates the generation document at each stage.
6. Client observes status via Firestore listener or API polling and shows stage-level progress.
7. On success, API issues a short-lived signed URL for preview/download. On failure, client offers a retry that reuses cached stages when inputs have not changed.

### 5.4 Delete video only

1. User invokes delete video from a ready project.
2. API verifies owner and deletes the object from storage.
3. API clears artifact metadata and marks the generation artifact deleted, retaining the project, review, plan, and approval.
4. Re-generating requires a fresh generation job and is charged as a new render; reusable audio may be cached if settings and text are unchanged.

## 6. Data model

The detailed Firestore schema, indexes, retention, and deletion behavior are specified in [DATABASE_DESIGN.md](./DATABASE_DESIGN.md). That document is the source of truth for collection and field definitions; this section gives the architecture-level overview.

Use Firestore paths scoped by account: user profile/preferences, projects, immutable brief versions, reviews, plan versions, generation jobs, idempotency mappings, usage ledger entries, and monthly quota counters. Keep structured records and metadata in Firestore; store video/audio binaries in private object storage.

The complete collection paths, field types, indexes, ownership rules, lifecycle, and migration notes live in [DATABASE_DESIGN.md](./DATABASE_DESIGN.md). The most important boundaries are:

- A review references the exact brief version it analyzed.
- A plan references its brief version and has a content hash; approval is bound to that hash.
- A generation references the approved plan hash and owns the resulting artifact metadata.
- The model returns a constrained, versioned scene schema. The renderer validates and maps it to fixed templates rather than executing generated markup or code.
- Storage keys remain private; the API issues short-lived signed URLs after checking ownership.

## 7. API surface

The endpoint names below are an architecture overview. The request/response contract and validation rules are defined in [API_CONTRACTS.md](./API_CONTRACTS.md).

All routes require a valid Firebase ID token except public static assets and health checks. The API derives `uid` from the verified token; never accept `ownerUid` as authority from request JSON.

| Method and route | Purpose |
| --- | --- |
| `GET /v1/projects` | List authenticated user's projects and statuses |
| `POST /v1/projects` | Create project from title/brief/duration/voice/style |
| `GET /v1/projects/{id}` | Load project, latest review/plan, and generation status |
| `PATCH /v1/projects/{id}` | Update project fields and increment brief revision where applicable |
| `DELETE /v1/projects/{id}` | Soft-delete project; enqueue artifact cleanup |
| `POST /v1/projects/{id}/reviews` | Run advisory review for current brief revision |
| `POST /v1/projects/{id}/plans` | Generate a plan draft for current brief revision |
| `PATCH /v1/projects/{id}/plans/{planId}` | Save user edits as a new version; clear approval |
| `POST /v1/projects/{id}/plans/{planId}/approve` | Approve exactly this plan hash |
| `POST /v1/projects/{id}/generations` | Create idempotent generation job |
| `GET /v1/projects/{id}/generations/{generationId}` | Get progress, safe error, and readiness |
| `POST /v1/projects/{id}/generations/{generationId}/download-url` | Return short-lived signed URL after ownership check |
| `DELETE /v1/projects/{id}/generations/{generationId}/artifact` | Delete video object but retain plan and project |
| `GET /healthz` | Liveness/readiness check; contains no sensitive diagnostics |

Use request IDs and idempotency keys for review, plan, and generation requests. Avoid sending full brief text in task payloads, logs, or error messages.

## 8. State machines and consistency

### Project workflow status

`draft` → `reviewed` → `plan_ready` → `approved` → `generating` → `ready`

Brief edits move the project back to `draft` and invalidate prior review/approval for the changed revision. Plan edits invalidate approval for the previous content hash. Video deletion moves a project from `ready` to `approved` (or `plan_ready` if approval policy requires reapproval) while preserving project data.

### Generation job status

`queued` → `generating_audio` → `rendering_scenes` → `assembling` → `uploading` → `verifying` → `ready`

Any stage can move to `failed` with `failedStage`, `safeErrorCode`, `retryable`, and attempt count. Only the worker changes generation stage after the job is created. Client progress values are display hints, not a guarantee of linear elapsed-time completion.

### Idempotency and retry

- Unique generation idempotency key per user request; duplicate submission returns the existing generation.
- Worker checks `status` and plan hash before doing billable work.
- Stage outputs keyed by hash of plan, voice, language, renderer/schema version, and target duration.
- Retry reuses valid stage outputs and never reuses an artifact if its settings differ.
- Retry count and backoff are bounded; permanent provider/validation errors are not retried automatically.

## 9. Security, privacy, and abuse controls

- Verify Firebase ID token on API endpoints and check project ownership server-side.
- Handle browser CORS preflight separately from application authentication. Reflect only exact origins from `WEB_ORIGINS`, permit the app's required methods and bearer/content-type headers, and do not enable credentialed cookies.
- The web client may read and transactionally create/update only the signed-in user's allowlisted `users/{uid}` profile fields under [`firestore.rules`](./firestore.rules). All project and privileged data remains API-only. Admin SDK requests bypass Firestore Security Rules, so API authorization remains mandatory.
- Use least-privilege service identities for API, task dispatcher, worker, and storage. Worker is private and only accepts authenticated task invocations.
- Keep Gemini, TTS, and object-store credentials in managed secrets; rotate without code changes.
- Validate all input sizes and supported durations; limit max description length and scene count.
- Apply per-user generation limits, concurrency caps, IP-level abuse controls, and cost ceilings. Add CAPTCHA only if abuse patterns justify it.
- Use provider paid-tier data terms and review retention settings before launch. Do not send unnecessary user identity or profile data to model/TTS vendors.
- Do not log raw briefs, narration, access tokens, audio, signed URLs, or full prompts. Log project/generation IDs, provider/model, stage, token/character counts, latency, status, and safe error code.
- Use private object storage, HTTPS, short-lived signed URLs, and a lifecycle policy for expired artifacts.
- Provide project/account deletion behavior and ensure deletion cleans media objects and temporary files.

## 10. Cost and capacity controls

- Enforce duration options from the server, not only the UI.
- Track actual AI token usage and TTS characters for each project/generation.
- Set an initial beta quota as a configurable value (proposed starting point: 10 videos per user per month, maximum one active generation); adjust after usage and budget are observed.
- Estimate cost before generation and show that generation/retry may use paid services.
- Configure cloud spend alerts plus application-level circuit breakers. Provider budget alerts are monitoring, not a reliable hard stop.
- Bound worker concurrency, timeout, retries, output size, and temporary disk usage.
- Set video retention to 30 days as a proposed default; allow the user to delete earlier. Confirm retention and monthly cap before public launch.
- Use storage lifecycle deletion and cleanup tasks to handle expired/deleted videos and orphaned intermediate files.
- Initial per-video estimate remains about $0.04–$0.09 for AI and voice for a 60-second result, before render/storage/egress/retries; use $0.15 as the cautious planning envelope until worker benchmark data is available.

## 11. Deployment and environments

### Environments

- **Local:** Vite client, Firebase Emulator Suite for Auth/Firestore where practical, local API, fake AI/TTS adapters or explicit developer keys, and local sample renderer.
- **Staging:** isolated Firebase/GCP project, low quotas, test-only provider keys, private test bucket, and short artifact retention.
- **Production:** separate project and secrets, explicit billing alerts/caps, allowlisted API origins, private task/worker access, and restricted admin access.

Never share production API keys, database, bucket, or OAuth credentials with local/staging environments.

### Region

Choose one region close to the first user base (India is the current assumption) for Firestore and Cloud Run, and co-locate compute with the database where the provider supports it. Confirm Cloud Tasks availability and object-storage transfer costs before creating production resources; Firestore location is difficult to change later.

### CI/CD

- Build and deploy the static frontend and backend/worker containers from versioned source.
- Use separate deploy targets for staging and production.
- Run schema/renderer validation and security checks in CI before production deploy.
- Store provider schemas, scene schema versions, Firestore rules, and infrastructure settings in version control.
- Make rollbacks possible for app code; retain old renderer/schema support long enough to finish queued jobs.

## 12. Observability and operations

For every generation, record:

- `projectId`, `generationId`, stage transitions, attempt number, model/provider identifiers, token/character usage, estimated/actual cost, stage latency, render duration, file size, validation result, and safe error category.
- Aggregated measures: completed videos, error rate by stage, p50/p95 generation time, cost/video, quota rejections, retry rate, and download rate.
- Alerts: provider authentication/configuration failures, elevated worker failures, sustained queue age, budget threshold, abnormal per-user generation, and storage cleanup failures.

Do not record user content in routine logs. For support debugging, provide an explicit opt-in diagnostic path with redaction rather than silently retaining prompts.

## 13. Key architectural decisions (ADR summary)

| ID | Decision | Status | Reason / consequence |
| --- | --- | --- | --- |
| ADR-001 | Keep a single web app/API plus a dedicated async generation worker | Proposed | Keeps MVP simple while moving long render work out of user requests |
| ADR-002 | Require Google sign-in and use Firebase Auth | Selected | Matches PRD and simplifies identity lifecycle |
| ADR-003 | Use Firestore for project/job metadata; object storage for media | Selected | Small structured records and binary media have different needs |
| ADR-004 | Require explicit approval of a versioned plan before generation | Selected | Implements product trust/quality gate |
| ADR-005 | Represent scenes with a strict, versioned declarative schema | Selected | Safe validation and deterministic rendering; disallows model-generated executable code |
| ADR-006 | Use hosted paid AI and TTS behind replaceable adapters | Proposed | Better consistency and quality than browser-local services; adds variable costs and vendor data terms |
| ADR-007 | Prefer server-side rendering for production; browser capture is prototype only | Proposed | More reliable output/audio and browser-independent export; requires worker compute |
| ADR-008 | Keep video objects private and issue short-lived signed URLs | Selected | Owner-only preview/download and controllable retention |
| ADR-009 | Use Cloudflare R2 for video artifacts | Provisional | Lower download egress exposure, with additional provider integration |
| ADR-010 | 720p, 16:9, 24 fps; initial artifact retention 30 days | Proposed | Matches the sample and constrains render/storage cost; confirm during MVP implementation |
| ADR-011 | Use Fastify 5 for the HTTP API | Selected | Static JSON Schemas cover request validation and response serialization; lifecycle hooks and generated request IDs fit the API's authentication and error-handling needs |
| ADR-012 | Use Gemini 2.5 Flash-Lite for live brief review | Selected | Low-cost structured text review; paid service avoids product improvement use of submitted prompts, and server-side caps constrain spend |
| ADR-013 | Use local mock by default and gated Gemini for live plan drafts | Selected for MVP | Allows end-to-end plan UI without provider cost; live generation is schema-validated, quota-limited, and separately acknowledged |
| ADR-014 | Keep TTS behind a replaceable worker adapter; compare ElevenLabs and Google Cloud TTS | Proposed | Supports voice audition without binding the product to a vendor; no provider is active until audio, terms, limits, and spend controls are reviewed |
| ADR-015 | Prototype Motion Canvas before choosing a renderer; retain Remotion as a comparison | Proposed | Motion Canvas fits structured 2D scenes and voiceover timing and is MIT licensed; render quality, memory, and performance remain unmeasured. See the [Phase 5 Decision Record](./PHASE5_DECISIONS.md). |
| ADR-016 | Deploy static web to Cloudflare Pages and API/worker/jobs to Cloud Run in `asia-south1` | Selected for release preparation | Separate environment projects and service identities; Cloud Tasks and Cloud Scheduler orchestrate async work and cleanup. Actual projects/domains/credentials remain operator-provisioned. See [deployment runbook](./infra/deploy/README.md). |

### ADR-011 — Fastify for the HTTP API

**Decision:** Use Fastify 5 with TypeScript for the SketchTalk API.

**Alternatives considered:** Node's built-in `http` server has no runtime dependency but would require custom routing, body parsing, validation, request IDs, and error handling. Express provides flexible routing and middleware, but request validation and response schemas would require separate conventions and packages. Fastify provides schema-based validation/serialization, lifecycle hooks, and a request ID by default, which maps directly to the API contract's validation, authentication, response, and traceability requirements.

**Guardrails:** Route schemas are trusted, version-controlled application code; never accept schemas from users or AI providers. Use schemas to reject unexpected request fields and prevent internal fields from leaking in responses. Normalize validation and internal failures to the documented `application/problem+json` shape. Generate request IDs at the API boundary and never use them as authentication evidence.

**Consequences:** The API adds Fastify and its schema tooling when implementation begins. The existing health endpoint will be migrated first, then Firebase ID-token verification and product routes will be added. See the official [Fastify validation and serialization guide](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/), [hooks guide](https://fastify.dev/docs/latest/Reference/Hooks/), and [logging guide](https://fastify.dev/docs/latest/Reference/Logging/).

### ADR-012 — Gemini for live brief review

**Decision:** Use Google's Gemini Developer API with `gemini-2.5-flash-lite` for live brief review. Keep the deterministic local reviewer as the default provider; an operator must explicitly set the live provider, a server-side API key, and the paid-service acknowledgement before content is sent to Google.

**Cost and data controls:** The current standard paid rates are $0.10 per million text input tokens and $0.40 per million output tokens. The request caps output at 1,000 tokens, does not enable grounding, reuses the cached review for the same brief version unless `force` is requested, and permits at most 20 live review attempts per user per UTC day. Token usage is recorded without storing prompts in the usage event. Google states paid-service prompts/responses are not used to improve products, while limited retention may occur for safety/security. The configured key's Cloud project must have active billing; the API cannot independently prove that billing tier. The live integration remains disabled until an operator supplies those settings.

The application limit is per user, not a hard project-wide dollar cap. Configure Google Cloud budget alerts for the billing project; Google notes budget alerts notify but do not automatically cap spend.

**Alternatives considered:** Keep the local deterministic rules only (no external data transfer, but shallow feedback); use a larger Gemini Flash model (higher token cost); or choose a different hosted model after quality/cost benchmarks. See [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing), [structured output](https://ai.google.dev/gemini-api/docs/structured-output), and [Gemini API terms](https://ai.google.dev/gemini-api/terms).

### ADR-013 — Gated live plan generation

**Decision:** Keep a deterministic local plan generator as the default and make Gemini 2.5 Flash-Lite the live provider behind a replaceable `PlanGenerator`. Live mode requires `PLAN_GENERATION_PROVIDER=gemini`, a server-side `GEMINI_API_KEY`, and a separate `PLAN_GENERATION_PAID_SERVICE_CONFIRMED=true` acknowledgement.

**Guardrails:** Validate every result against scene schema v1 and plan policy before persistence. Do not enable search grounding. Cap output at 4,000 tokens, allow at most five successful calls and 20 total attempts per user per UTC day, reserve quota before a provider call, prevent concurrent same-brief calls, and record token counts/estimated cost without storing prompt text in usage events. A live request sends the brief description, target duration, and optional advisory review summary. Live mode remains disabled by default.

**Consequences:** The live plan provider is a separate paid path from brief review; enabling one does not enable the other. A successful draft may still need user correction and approval. The selected renderer remains unchosen, and plans are not video artifacts. Cost and data terms must be rechecked before deployment.

## 14. Open decisions for review

These remain open before public production use:

1. Provision the selected service stack separately for staging and production using the [deployment runbook](./infra/deploy/README.md).
2. Confirm the live Gemini review configuration and billing project before enabling it in deployment; source-grounded fact-checking remains out of scope.
3. Pick the narration provider after comparing real English India/US audio samples.
4. Choose Motion Canvas vs SVG/Canvas + FFmpeg after rendering 30/60/90-second samples and checking export quality, license, and worker memory/time.
5. Confirm the private storage setup, 30-day artifact retention behavior, and initial monthly cost ceiling.
6. Confirm 720p/24 fps and the initial beta quota against rendered samples.
7. Record final production spend caps, notification destinations, and service identities.

## 15. Implementation sequence

1. Create repository application skeleton and local/staging configuration.
2. Implement Google sign-in, owner-scoped projects, Firestore rules/API authorization, and project CRUD.
3. Implement versioned brief review and plan generation with strict schemas and cost/usage records.
4. Implement plan editing, approval/hash invalidation, and duration validation.
5. Spike TTS and renderer choices with one love story and one technical explainer; export video with spoken narration and captions.
6. Implement generation job/worker, queue, idempotency, progress, retries, storage upload, and signed download.
7. Implement preview, separate artifact deletion, retention cleanup, usage limits, and cost circuit breakers.
8. Deploy a limited beta; measure success, reliability, quality, and cost before opening public capacity.

## 16. References

- [Firebase Google sign-in for web](https://firebase.google.com/docs/auth/web/google-signin)
- [Firebase Admin ID-token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens)
- [Firestore Security Rules](https://firebase.google.com/docs/firestore/security/get-started)
- [Cloud Tasks retry configuration](https://docs.cloud.google.com/tasks/docs/configure-retry-task)
- [Cloud Run Jobs](https://docs.cloud.google.com/run/docs/create-jobs)
- [Cloud Run pricing](https://cloud.google.com/run/pricing)
- [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing/)
- [Google Cloud TTS pricing](https://cloud.google.com/text-to-speech/pricing)
- [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/)
- [FFmpeg legal considerations](https://ffmpeg.org/legal.html)
- [Motion Canvas](https://github.com/motion-canvas/motion-canvas)
