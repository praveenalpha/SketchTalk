# Background worker

This workspace implements scheduled project cleanup, the generation task endpoint, a deterministic local fake worker, scene rendering/MP4 verification, private artifact storage adapters, and gated TTS provider integration.

## Project deletion retention

The API hides a deleted project immediately and creates an owner-scoped cleanup job with a 30-day retention period. Run this worker hourly (for example, as a Cloud Run Job triggered by Cloud Scheduler) to purge due Firestore project trees. Configure `FIREBASE_PROJECT_ID` and Application Default Credentials. `FIRESTORE_EMULATOR_HOST` can point to a local emulator for development.

```sh
npm run build --workspace @sketchtalk/worker
npm run cleanup:deleted-projects --workspace @sketchtalk/worker
```

The cleanup worker uses leases so interrupted project purges can be reclaimed. It deletes private video, caption, and per-scene audio objects before recursively deleting Firestore data and generation dispatch/lookup records; failures retain the scheduled job for retry.

## Video retention and account deletion

Schedule both cleanup commands at least hourly with the same Firebase project, Admin credentials, and private storage configuration as the generation worker:

```sh
npm run cleanup:media-artifacts --workspace @sketchtalk/worker
npm run cleanup:deleted-accounts --workspace @sketchtalk/worker
```

Ready artifacts expire 30 days after upload. Expiry first hides the artifact and enqueues idempotent private-prefix removal. The media cleanup job also removes stale local temp directories older than 24 hours. Account deletion waits through a 30-day cancellation window, then removes private media and server-only queue records, recursively deletes the owner's Firestore tree, and deletes Firebase Auth last. Storage/Firestore/Auth failures are retried with bounded backoff. `cleanup:deleted-projects` handles the separate 30-day project recovery window.

The R2 adapter checks per-object errors returned by `DeleteObjects`; a partial delete throws so the cleanup job remains retryable. Do not treat an HTTP-successful bulk-delete response as proof that every object was removed.

## Local fake generation

The local fake mode renders validated SVG scenes to MP4, sampling motion at 12 fps and encoding at 24 fps. It sets `demoMode: true` and keeps files private under `generation-output/` (ignored by Git). Audio is silent by default. For a macOS development worker, add `GENERATION_LOCAL_NARRATION=macos` to `.env.worker.local` and restart `npm run dev:generation-worker`. New jobs use the Mac's Rishi voice for Indian English and Samantha for US English without a cloud TTS request. The worker measures each scene's narration before timing captions and embeds the audio in the downloaded MP4. Existing MP4s need a new generation to include narration.

Story scenes use full-frame illustrated sets, reusable character poses, and action-specific timing. The crow shots sample at 24 fps and cover flight, landing, reaching for low water, picking up a pebble, dropping pebbles, and drinking. During the drop, the pebble makes contact before the water rises and the crow reacts. Other story actions include walking with a prop, handing it to a second character, pouring, and reacting to a flower blooming.

### OpenToonz story rendering

With OpenToonz 1.8 available locally, set `OPENTOONZ_TCOMPOSER` to the absolute path of its bundled `tcomposer` executable and `OPENTOONZ_STUFF_DIR` to the absolute path of its resource directory. Restart the worker after changing these settings. SketchTalk writes the approved artwork as separate setting and action levels, builds an OpenToonz exposure sheet for each story shot, and uses `tcomposer` to composite the frames. FFmpeg assembles the MP4 with narration and captions. A finished export records the number of OpenToonz shots in its MP4 comment and the worker log.

With both settings omitted, the existing SVG renderer composites the story. Diagram scenes continue to use SVG. A configured OpenToonz export that fails surfaces a render failure. The default cloud worker image uses the SVG renderer.

**The Heavy Lift** uses five canyon shots for Barnaby's balloon attempt, his wing attempt, spotting Pip across the gap, lifting a log with his trunk, and crossing the completed bridge. Create a new draft and approve it to replace an older storyboard. Every MP4 records the results of its own approved generation.

```sh
npm run dev:generation-worker
```

Start the Firebase Auth/Firestore emulators, API, web app, and this worker in separate terminals. Set `GENERATION_MODE=local-fake`, `FIREBASE_PROJECT_ID=demo-sketchtalk-local`, and `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080` in `apps/worker/.env.worker.local` (copy `apps/worker/.env.example` first). The root command builds the worker before starting it. The worker polls the outbox every second and revalidates the approved plan/hash before claiming a task. If a demo generation remains queued, confirm this process is still running and that its Firebase project and emulator host match the API configuration.

## Production task delivery and media

The private Fastify worker accepts `POST /tasks/generate`. In production it verifies a Google-signed OIDC ID token, its audience, and the allowlisted Cloud Tasks service-account email. Queue configuration must cap attempts at three and use bounded backoff. Only project and generation IDs are sent in task bodies. Leases, approved-plan/hash rechecks, and generation-scoped stage audio make duplicate task delivery idempotent.

Run the API outbox dispatcher as a scheduled Cloud Run Job at least once per minute (`npm run dispatch:generation-outbox --workspace @sketchtalk/api`). It drains pending Cloud Tasks submissions with capped backoff and checks dispatched rows for lost/expired workers. The API also attempts immediate delivery, but production progress does not depend on a user polling the browser. Deploy the generationQueue composite index before enabling the dispatcher.

For R2, set `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, and `R2_SECRET_ACCESS_KEY`; the bucket must be private. Local development uses the private filesystem adapter. Project-retention cleanup deletes objects under the user's project/generation prefix before removing project data.

## Text-to-speech feasibility

`src/narration/TtsProvider.ts` defines the replaceable server-side provider contract. The worker can use either the ElevenLabs or Google adapter only in `GENERATION_MODE=provider`, with `GENERATION_PAID_SERVICES_CONFIRMED=true` and server-side credentials. Google generation uses `GoogleAuth` with Application Default Credentials, so a deployed worker's service identity supplies and automatically refreshes access tokens; do not configure a copied short-lived access token for the long-running worker. Grant that identity the required Text-to-Speech API permission. Local fake mode never uses the adapters. Voice/provider evaluation, terms, costs, and renderer decisions remain open; do not enable paid mode until those decisions are approved. Keep keys out of web variables, Firestore, logs, and source control.

Provider failures carry both `retryDisposition` (`never`, `safe`, or `uncertain`) and `billingRisk` (`none`, `possible`, or `confirmed`). A timeout, transport loss, 408/5xx response, or unreadable/invalid success payload has uncertain outcome and possible billing; automatic retries must not repeat those calls without an idempotency guarantee or explicit duplicate-charge policy. A 429 is marked safe to retry; definite request rejections are non-retryable. Invalid alignment is discarded as `null` rather than exposed downstream. Accepted timing arrays are capped at 20,000 entries, ordered, non-reversed, and bounded to 600 seconds.

### Generate audition files

The voice audition command requires an explicit `--confirm-paid-requests` flag and a selected voice/sample set. It stores MP3 and non-content metadata under the ignored `apps/worker/voice-evaluation-output/` directory. Each selected sample makes one provider request. A crash or uncertain response leaves a marker that blocks an accidental duplicate; inspect the provider usage dashboard before manually removing an `*.uncertain.json` marker.

```sh
npm run build --workspace @sketchtalk/worker
cp apps/worker/.env.example apps/worker/.env.worker.local
# Put the key or short-lived OAuth token in apps/worker/.env.worker.local.
npm run voice-evaluation --workspace @sketchtalk/worker -- --provider elevenlabs --voice-id YOUR_VOICE_ID --model-id eleven_v4 --samples story,technical,numbers --confirm-paid-requests
npm run voice-evaluation --workspace @sketchtalk/worker -- --provider google --voice-id en-IN-Neural2-A --samples story,technical,numbers --confirm-paid-requests
```

The example `.env.worker.local` file is ignored by Git. For a local Google audition, create a short-lived token with `gcloud auth print-access-token` after authenticating to a project with Text-to-Speech enabled and billing configured, then place it in the local file. This token is for the one-shot audition CLI only; production generation uses refreshable Application Default Credentials. Do not paste credentials into chat or commit them. Starting with `--samples story` limits the first audition to one request.

Artwork drafts require OpenToonz. The worker checks the approved manifest and PNG checksums before narration, imports independent setting, shadow, prop, and character columns, and encodes them alongside the usual audio and captions. The worker reuses one set across all four beats and keeps the prop fixed until the lift. Generated images remain private under the project's artwork prefix. The API setup and local sample are in the [API guide](../api/README.md#generated-artwork-drafts).
