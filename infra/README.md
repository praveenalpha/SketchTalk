# Infrastructure placeholders

The Firebase CLI rules allow the signed-in owner to read and update only their allowlisted `users/{uid}` profile, matching the already-published profile rules. Project and workflow documents remain denied to direct browser access. The API uses the Admin SDK, which bypasses Firestore Rules; every API endpoint must perform explicit authentication and owner checks.

Cloud Run, Cloud Tasks, object storage, production projects, and secrets are intentionally not provisioned. The local emulator suite uses the `demo-sketchtalk-local` project ID and does not need production credentials.
