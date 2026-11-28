# SketchTalk API

The API uses Fastify and Firebase Admin. All `/v1/*` routes require a verified Firebase ID token except `GET /v1/healthz`. The existing `/healthz` liveness route is also public. No project endpoints are registered in this step.

## Local authentication configuration

Set `FIREBASE_PROJECT_ID` to the Firebase project ID. Firebase Admin uses Application Default Credentials (ADC); point `GOOGLE_APPLICATION_CREDENTIALS` to a service-account JSON file stored outside the repository, or use the runtime identity provided by the hosting environment. Never commit service-account JSON or place it in a `VITE_*` variable.

For the Firebase Authentication Emulator, set `FIREBASE_AUTH_EMULATOR_HOST` to its host and port without a protocol, for example `127.0.0.1:9099`, and use the same project ID as the web app. The Firebase Admin SDK reads this variable directly.

Example shell environment (use the actual local project ID and a private credential path if needed):

```sh
export FIREBASE_PROJECT_ID="your-firebase-project-id"
export GOOGLE_APPLICATION_CREDENTIALS="/secure/path/to/service-account.json"
# Optional when using the Auth Emulator:
export FIREBASE_AUTH_EMULATOR_HOST="127.0.0.1:9099"
npm run dev:api
```

The API starts without a Firebase project ID so the public health routes remain available. Protected requests return `503 firebase_auth_unavailable` until the project ID and usable Admin credentials are configured.

## Authentication and errors

- Send Firebase client ID tokens as `Authorization: Bearer <token>`.
- The API verifies the signature, issuer, audience, and expiration with Firebase Admin before attaching `request.user.uid`.
- Token revocation is not checked on every request in this step; Firebase documents that a revocation check makes an additional Auth backend request.
- Missing or invalid credentials return `401` using the `application/problem+json` response shape in [API_CONTRACTS.md](../../API_CONTRACTS.md).
- Every response includes a server-generated `x-request-id`. Caller-supplied request IDs are ignored.
- Error responses and logs do not include tokens, credential content, raw briefs, or upstream authentication messages.

## Health

- `GET /healthz` returns the existing service liveness response.
- `GET /v1/healthz` returns the versioned API health response and requires no token.
