# Background worker

This workspace currently implements scheduled cleanup for soft-deleted projects. Video rendering, TTS, and generation queue processing are still unimplemented.

## Project deletion retention

The API hides a deleted project immediately and creates an owner-scoped cleanup job with a 30-day retention period. Run this worker hourly (for example, as a Cloud Run Job triggered by Cloud Scheduler) to purge due Firestore project trees. Configure `FIREBASE_PROJECT_ID` and Application Default Credentials. `FIRESTORE_EMULATOR_HOST` can point to a local emulator for development.

```sh
npm run build --workspace @sketchtalk/worker
npm run cleanup:deleted-projects --workspace @sketchtalk/worker
```

The worker uses leases so interrupted jobs can be reclaimed, retries failures with exponential backoff, and writes an observable job status. If a generation refers to stored media through `artifact.objectKey`, the job is deferred with `media_cleanup_not_configured`; configure an object-storage cleanup adapter before using generated media in production. The worker does not claim successful deletion while media remains.
