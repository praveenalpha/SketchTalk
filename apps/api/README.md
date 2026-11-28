# SketchTalk API

The API uses Fastify and Firebase Admin. All `/v1/*` routes require a verified Firebase ID token except `GET /v1/healthz`. The existing `/healthz` liveness route is also public. Project create/list/detail/rename/soft-delete routes are implemented; review, planning, and generation routes remain future work.

## Local Firebase Emulator setup

Local development uses a demo project ID so the app cannot accidentally access a live Firebase project. The Firebase CLI configuration starts Authentication and Firestore emulators on `127.0.0.1:9099` and `127.0.0.1:8080`. The API listens on `127.0.0.1:8081` locally to avoid the Firestore emulator's port.

1. Install Java 21 or newer and the [Firebase CLI](https://firebase.google.com/docs/cli) if they are not already installed; for the CLI, use `npm install --global firebase-tools`.
2. In the repository root, copy `.env.api.example` to `.env.api.local`.
3. Copy `apps/web/.env.emulator.example` to `apps/web/.env.local` for web sign-in/profile testing. Preserve your existing local Firebase config by backing it up first if you need it later.
4. Start the emulators with `npm run emulators`.
5. In separate terminals, run `npm run dev:api` and `npm run dev:web`.

The API loads `.env.api.local` using Node's `--env-file-if-exists`; this file is ignored by Git. Set `PORT=8081` in it (the API default is also 8081). `WEB_ORIGINS` is a comma-separated exact-origin allowlist for browser access; local defaults allow Vite at `127.0.0.1:5173` and `localhost:5173`, while production must set the deployed web origin explicitly. The API handles only the allowed origins' preflight requests and permits the bearer authorization/content-type headers used by the web client. The web SDK connects to the local Auth and Firestore emulators only when `VITE_USE_FIREBASE_EMULATORS=true`. The API Admin SDK connects to them through `FIREBASE_AUTH_EMULATOR_HOST` and `FIRESTORE_EMULATOR_HOST`. All three Firebase project ID values must remain `demo-sketchtalk-local`.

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
