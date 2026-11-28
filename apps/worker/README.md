# Background worker

This workspace currently implements scheduled cleanup for soft-deleted projects. Video rendering, TTS, and generation queue processing are still unimplemented.

## Project deletion retention

The API hides a deleted project immediately and creates an owner-scoped cleanup job with a 30-day retention period. Run this worker hourly (for example, as a Cloud Run Job triggered by Cloud Scheduler) to purge due Firestore project trees. Configure `FIREBASE_PROJECT_ID` and Application Default Credentials. `FIRESTORE_EMULATOR_HOST` can point to a local emulator for development.

```sh
npm run build --workspace @sketchtalk/worker
npm run cleanup:deleted-projects --workspace @sketchtalk/worker
```

The worker uses leases so interrupted jobs can be reclaimed, retries failures with exponential backoff, and writes an observable job status. If a generation refers to stored media through `artifact.objectKey`, the job is deferred with `media_cleanup_not_configured`; configure an object-storage cleanup adapter before using generated media in production. The worker does not claim successful deletion while media remains.

## Text-to-speech feasibility

`src/narration/TtsProvider.ts` defines the replaceable server-side provider contract. `ElevenLabsTtsProvider.ts` is a disconnected feasibility adapter for ElevenLabs' timestamped speech endpoint. It is not wired to the inactive generation worker. It receives its key through constructor injection so later runtime configuration can use a managed secret; never place a provider key in web variables, Firestore, logs, or source control. Do not send a request until voice/provider evaluation, account terms, and spend controls are approved. No environment key is required to build or typecheck the adapter.

Provider failures carry both `retryDisposition` (`never`, `safe`, or `uncertain`) and `billingRisk` (`none`, `possible`, or `confirmed`). A timeout, transport loss, 408/5xx response, or unreadable/invalid success payload has uncertain outcome and possible billing; automatic retries must not repeat those calls without an idempotency guarantee or explicit duplicate-charge policy. A 429 is marked safe to retry; definite request rejections are non-retryable. Invalid alignment is discarded as `null` rather than exposed downstream. Accepted timing arrays are capped at 20,000 entries, ordered, non-reversed, and bounded to 600 seconds.
