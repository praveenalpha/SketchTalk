# SketchTalk API

The API uses Fastify and Firebase Admin. All `/v1/*` routes require a verified Firebase ID token except `GET /v1/healthz`. The existing `/healthz` liveness route is also public. Project CRUD, brief review/plan workflows, and the asynchronous generation request/status API are implemented.

## Local Firebase Emulator setup

Local development uses a demo project ID so the app cannot accidentally access a live Firebase project. The Firebase CLI configuration starts Authentication and Firestore emulators on `127.0.0.1:9099` and `127.0.0.1:8080`. The API listens on `127.0.0.1:8081` locally to avoid the Firestore emulator's port.

1. Install Java 21 or newer and the [Firebase CLI](https://firebase.google.com/docs/cli) if they are not already installed; for the CLI, use `npm install --global firebase-tools`.
2. In the repository root, copy `.env.api.example` to `.env.api.local`.
3. Copy `apps/web/.env.emulator.example` to `apps/web/.env.local` for web sign-in/profile testing. Preserve your existing local Firebase config by backing it up first if you need it later.
4. Start the emulators with `npm run emulators`.
5. In separate terminals, run `npm run dev:api` and `npm run dev:web`.

The API loads `.env.api.local` using Node's `--env-file-if-exists`; this file is ignored by Git. Set `NODE_ENV=development` and `PORT=8081` in it (the API port defaults to 8081). A deterministic media-signing fallback is permitted only for tests or explicit `development` mode connected to a loopback Firestore emulator. Staging/production and non-emulator development must set a unique `GENERATION_MEDIA_SIGNING_SECRET` of at least 32 bytes. `WEB_ORIGINS` is a comma-separated exact-origin allowlist for browser access; local defaults allow Vite at `127.0.0.1:5173` and `localhost:5173`, while non-local environments must set the deployed web origin explicitly. The API handles only the allowed origins' preflight requests and permits the bearer authorization/content-type headers used by the web client. The web SDK connects to the local Auth and Firestore emulators only when `VITE_USE_FIREBASE_EMULATORS=true`. The API Admin SDK connects to them through `FIREBASE_AUTH_EMULATOR_HOST` and `FIRESTORE_EMULATOR_HOST`. All three Firebase project ID values must remain `demo-sketchtalk-local`.

## Local video generation

Set `GENERATION_MODE=local-fake` in `.env.api.local` and `.env.worker.local`. This requires no TTS, queue, or object-storage credentials. The deterministic local MP4 uses validated scene templates, zoom motion, burned-in captions, and a silent audio placeholder; the API marks it `demoMode: true`. It makes no provider calls.

Start the emulators, API, web app, and worker in separate terminals:

```sh
npm run build
npm run dev:api
npm run dev:web
npm run generation-worker:local --workspace @sketchtalk/worker
```

The local worker polls the Firestore outbox. MP4 and VTT files stay under the ignored `apps/worker/generation-output/` directory and are not served publicly. Ready videos can be previewed with captions and downloaded through owner-checked, five-minute API proxy URLs.

## Cloud Tasks and private storage

For production, set `GENERATION_MODE=provider` for API and worker. Configure `CLOUD_TASKS_PROJECT_ID`, `CLOUD_TASKS_LOCATION`, `CLOUD_TASKS_QUEUE`, `GENERATION_WORKER_URL`, and `GENERATION_WORKER_SERVICE_ACCOUNT`. The API rejects generation requests with `503` if these delivery settings are incomplete. Create the queue with a maximum of three attempts and bounded exponential backoff; task bodies contain only project and generation IDs. Grant the API runtime identity permission to enqueue Cloud Tasks, and grant the task service account `roles/run.invoker` on the private worker service.

Deploy `infra/firebase/firestore.indexes.json`, build the API image, and run the one-shot outbox command as a scheduled Cloud Run Job at least once per minute:

```sh
npm run build --workspace @sketchtalk/api
npm run dispatch:generation-outbox --workspace @sketchtalk/api
```

The dispatcher drains due pending outbox rows, retries enqueue failures with capped backoff, and watches dispatched tasks so abandoned/expired worker leases can be redelivered. This runs independently of the browser; status polling remains a user-facing progress mechanism and recovery path.

Configure a private R2 bucket using `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, and `R2_SECRET_ACCESS_KEY`. The worker stores owner/project/generation-prefixed object keys and verifies media before marking a generation ready. Production API must set `PUBLIC_API_BASE_URL` and `GENERATION_MEDIA_SIGNING_SECRET` (at least 32 random bytes) through the hosting secret manager. Paid TTS is gated by `GENERATION_PAID_SERVICES_CONFIRMED=true` on both API and worker, provider credentials on the worker, and four explicit operator estimates/caps: `GENERATION_TTS_COST_PER_1000_CHARS_USD`, `GENERATION_PER_USER_MONTHLY_SPEND_CAP_USD`, `GENERATION_GLOBAL_MONTHLY_SPEND_CAP_USD`, and `GENERATION_MAX_ESTIMATED_COST_PER_VIDEO_USD`. Generation is rejected if configuration is missing or reserved/committed estimates exceed a cap. These are estimated-cost controls, not a provider billing guarantee. For Google Cloud TTS, use the worker's runtime service identity with the required Text-to-Speech API permission; the worker uses Application Default Credentials and refreshes access tokens automatically. Voice/provider, renderer, and storage decisions remain provisional until Phase 5 listening/export review is complete; do not enable provider mode for public traffic yet.

## Result media, spend limits, and account cleanup

Deploy the indexes in `infra/firebase/firestore.indexes.json`. Schedule these worker commands hourly with the worker's Firebase Admin identity and private storage access:

```sh
npm run cleanup:media-artifacts --workspace @sketchtalk/worker
npm run cleanup:deleted-projects --workspace @sketchtalk/worker
npm run cleanup:deleted-accounts --workspace @sketchtalk/worker
```

The media cleanup job removes artifacts after 30 days and retries queued private-prefix deletion. It also removes stale `sketchtalk-generation-*` temp directories older than 24 hours from the host temp directory. Project deletion hides data immediately and purges it after a 30-day recovery window. Account deletion can be cancelled during its 30-day grace period; after expiry the worker removes media, server-only queue/lookup records, and user Firestore data, then deletes the Firebase Auth account. Keep these jobs scheduled and alert on nonzero deferred counts. Local `.env.api.local` should set `PUBLIC_API_BASE_URL=http://127.0.0.1:8081`; production uses the deployed API origin.

## Operational logging and alerts

API and task-worker logs are structured JSON. API request/error events include a server request ID and stable safe code; authorization headers are redacted, media token paths are masked, and user text/provider responses are not logged. Generation worker events report opaque project/generation IDs, stage, elapsed/render duration, attempt count, safe failure code, and artifact byte size. Scheduled cleanup and dispatch jobs emit an `event`, severity, and bounded counters; they exit nonzero if dispatch/cleanup work failed or the alert threshold was exceeded.

- Queue age warning: set `GENERATION_QUEUE_AGE_ALERT_SECONDS` (default 300). `dispatch:generation-outbox` exits nonzero when oldest due queue age reaches this value or delivery failures occur.
- Spend warning: set `GENERATION_SPEND_ALERT_THRESHOLD_PERCENT` (default 80; allowed 50–100). Provider generation logs `generation_spend_threshold` when a new reservation projects global monthly estimated usage at or above that percentage of the configured cap.
- Apply the Cloud Monitoring log-match alert policies in [`infra/monitoring`](../../infra/monitoring/README.md) with an environment-specific, actively monitored notification channel. The policies cover spend threshold, generation failure, queue/cleanup warnings, and API errors. Verify channel delivery; logs do not send notifications by themselves.

## Brief review providers

Review requests use the deterministic local mock by default (`BRIEF_REVIEW_PROVIDER=mock`) and make no external model call. To enable live Gemini review, use the fixed `gemini-2.5-flash-lite` model and set `BRIEF_REVIEW_PROVIDER=gemini`, `GEMINI_API_KEY`, and `GEMINI_PAID_SERVICE_CONFIRMED=true`. Use an API key from a Google Cloud project with active billing; the API cannot verify billing status from the key itself. Keep the key in the ignored `.env.api.local` for local development and use Google Secret Manager or the hosting platform's secret store in production. Never put it in a web `VITE_*` variable or commit it.

The project Idea Studio uses an independent switch: `IDEA_ASSISTANT_PROVIDER=mock|gemini`, with `IDEA_ASSISTANT_MODEL=gemini-3.5-flash-lite` as the default model. It reuses the server-only `GEMINI_API_KEY` but does not enable live brief review or plan generation. The local mock is the default. Live chat calls are capped at 20 attempts per user per UTC day; chat messages are held only in browser memory and are not written to Firestore or request logs. When enabling Gemini, disclose that free-tier data terms may allow Google to use submitted content to improve its products, and advise users not to send sensitive details. The API cannot verify a key or account's available quota without making a provider request.

Before deploying the live integration, review Google's current Gemini API Additional Terms. They currently restrict using the API in an application directed to or likely to be accessed by people under 18, and describe the API as for professional/business developer use. SketchTalk's intended users are adult creators and educators, but its eventual audience/access controls must be checked against those terms before public deployment.

The live reviewer sends only the current brief description and selected duration, requests schema-constrained JSON, caps generated output at 1,000 tokens, does not use search grounding, caches completed reviews by brief version unless `force` is requested, and allows at most 20 successful uncached live calls per user per UTC day with up to 60 total attempts. Concurrent same-brief requests share a transactional in-flight reservation; duplicates receive a retryable conflict rather than triggering another model call. Provider failures release the success reservation. Token usage and an estimated USD cost are stored in a content-free usage event. Current Gemini 2.5 Flash-Lite standard paid rates are $0.10 per million text input tokens and $0.40 per million output tokens; rates may change. Google's paid-service terms say prompts and responses are not used to improve Google products, while limited retention for safety/security may apply. Review remains advisory, not a fact-check. See the [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing), [structured output guide](https://ai.google.dev/gemini-api/docs/structured-output), and [Gemini API terms](https://ai.google.dev/gemini-api/terms).

The 20-per-user daily cap is not a project-wide spending cap. Set a [Google Cloud billing budget](https://cloud.google.com/billing/docs/how-to/budgets) or an eligible [spend cap](https://cloud.google.com/billing/docs/how-to/budgets-spend-caps) for the billing project before enabling live calls; an alerts-only budget notifies you but does not itself stop billing. The spend-cap feature may not be available for every account/service combination.

## Script and scene planning

`POST /v1/projects/{projectId}/plans` uses a deterministic mock planner by default. Live Gemini planning uses `gemini-3.5-flash-lite` and is separately gated by `PLAN_GENERATION_PROVIDER=gemini`, `GEMINI_API_KEY`, and `PLAN_GENERATION_PAID_SERVICE_CONFIRMED=true`; review-provider opt-in alone does not enable plan generation. Live planning is limited to five successful plans and 20 total attempts per user per UTC day, uses at most 8,192 output tokens, disables search grounding, and records token counts/estimated cost without storing the submitted prompt in the usage event. The paid-tier estimate uses $0.30 per million input tokens and $2.50 per million output tokens; free-tier pricing and data terms differ. The output is parsed against the versioned shared plan/scene schema before persistence. Configure the provider only in a local ignored environment file or hosting secret manager; no live call is needed for local mock development.

Gemini plans record prompt version `scene-plan-v6`. The classic thirsty crow fable uses six built-in shots and asks Gemini only for narration and captions. The Heavy Lift uses five built-in elephant and canyon shots. Both storyboards use their built-in narration if the parsed response omits scene text. Other briefs use the general planner, which requires a character list for story scenes. Descriptive actions such as “help the flowers” are accepted when their leading verb maps to a supported action. Unsupported or missing story values in a general plan return `502 plan_output_invalid`. Run the mocked provider checks from the repository root with `node --import tsx --test apps/api/test/geminiPlanGenerator.test.mjs`.

## Project deletion and retention

Project deletion hides the project immediately and retains its Firestore data and private artifacts for 30 days. The API returns a cleanup job ID and `purgeAfter` timestamp; the owner can query `GET /v1/project-deletions/{projectId}` for status. Deploy the Firestore indexes in `infra/firebase/firestore.indexes.json` and schedule the worker described in [`apps/worker/README.md`](../worker/README.md). The worker removes private object prefixes before recursively deleting project data.

Firebase Admin uses Application Default Credentials for non-emulator runs. Set `FIREBASE_PROJECT_ID` and ADC via `GOOGLE_APPLICATION_CREDENTIALS` (path outside this repository) or the hosting runtime identity. Never commit service-account JSON or put it in a `VITE_*` variable. In emulator mode the API initializes with the project ID and does not need ADC.

Example non-emulator environment (use the actual project ID and a private credential path):

```sh
export FIREBASE_PROJECT_ID="your-firebase-project-id"
export GOOGLE_APPLICATION_CREDENTIALS="/secure/path/to/service-account.json"
# Do not set emulator host variables when intentionally connecting to a live project.
npm run dev:api
```

The API starts without a Firebase project ID so the public health routes remain available. Protected requests return `503 firebase_auth_unavailable` until the project ID and usable Admin credentials are configured.

## Firestore access and rules

- `getFirebaseAdminFirestore()` in `src/firebase/firestore.ts` provides the API's Admin Firestore client. Admin requests bypass Firestore Security Rules; every API data operation must enforce ownership in trusted server code.
- The web client is connected to the emulators for local development. The emulator rules allow only the signed-in owner to read/update the allowlisted `users/{uid}` profile. Project and workflow records remain unavailable to direct browser access.
- Emulator data is local and disposable. Use the Emulator UI at `http://127.0.0.1:4000` to inspect Auth users and Firestore documents.
- Do not deploy the demo project's emulator configuration as a production project setup. Production credentials and project IDs remain outside this local template.

## Authentication and errors

- Send Firebase client ID tokens as `Authorization: Bearer <token>`.
- The API verifies the signature, issuer, audience, and expiration with Firebase Admin before attaching `request.user.uid`.
- Route handlers should use `requireAuthenticatedUser(request)` and `requireResourceOwner(request, ownerUid)` from `src/auth/authorization.ts`; never trust an owner UID from request parameters or body as the caller's identity.
- `requireResourceOwner` returns the authenticated user only when the loaded resource's stored owner UID matches the verified token UID. Missing or mismatched owner values return the same generic `404 not_found` response.
- Token revocation is not checked on every request in this step; Firebase documents that a revocation check makes an additional Auth backend request.
- Missing or invalid credentials return `401` using the `application/problem+json` response shape in [API_CONTRACTS.md](../../API_CONTRACTS.md).
- Every response includes a server-generated `x-request-id`. Caller-supplied request IDs are ignored.
- Error responses and logs do not include tokens, credential content, raw briefs, or upstream authentication messages.

## Health

- `GET /healthz` returns the existing service liveness response.
- `GET /v1/healthz` returns the versioned API health response and requires no token.

## Generated artwork drafts

Set `GENERATION_ARTWORK_PROVIDER=fixture` on a local API using the demo Firestore emulator. In a 30-second project with the description **Mina and the Lantern**, choose **Create draft with artwork** in Script & Scenes. Review the setting, prop, and character poses, then approve and generate using a worker with OpenToonz configured. The standard plan flow remains available for other briefs.

For live artwork, set `GENERATION_ARTWORK_PROVIDER=gemini` and `ARTWORK_IMAGE_REQUESTS_CONFIRMED=true` on the API with the existing server-side Gemini key. The optional `ARTWORK_GEMINI_IMAGE_MODEL` overrides the default `gemini-3.1-flash-lite-image`. One draft requests up to three images plus planning and image understanding. The API reserves at most one live artwork attempt per user per UTC day and six across the environment. Failed calls can still count toward usage.

Enable this mode with a worker that has OpenToonz and shares the API's private object storage. The first version supports one character, one handheld object, and one setting in a 30-second story. The four beats are notice, reach, lift, and react. The service rejects incompatible briefs and unusable artwork. A new draft creates a new asset set. Caption and narration edits keep the same asset set and preserve the beat order. The approved plan hash includes the artwork manifest hash.

The owner-only capability endpoint is `GET /v1/artwork/capability`. Create a draft with `artwork: true` on the existing plans endpoint. The owner-only artwork endpoint is `GET /v1/projects/{projectId}/artwork/{setId}/{role}`. Firestore stores metadata and checksums. PNGs use the private project prefix and follow project and account deletion.
