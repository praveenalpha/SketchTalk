# SketchTalk — API Contracts

**Status:** API design draft  
**Date:** November 28, 2026  
**Version prefix:** `/v1`  
**Related documents:** [PRD](./PRD.md) · [Database Design](./DATABASE_DESIGN.md) · [Architecture Design](./ARCHITECTURE.md)

## 1. Purpose and scope

This document defines the MVP HTTP API used by the web client. It covers authentication, endpoint behavior, JSON request/response shapes, validation, errors, idempotency, and asynchronous generation status.

The API does not expose provider API keys, direct database access, raw storage object keys, or internal worker endpoints to the browser. Google sign-in is handled by Firebase Authentication's client SDK; this API accepts the resulting Firebase ID token.

## 2. Contract conventions

- Base path: `/v1`.
- Request and response body: JSON, UTF-8.
- Timestamp format: RFC 3339 UTC, for example `2026-11-28T10:30:00Z`.
- Resource IDs are opaque strings created by the server. Clients must not construct Firestore paths from them.
- The API derives user identity from the verified Firebase token. Request bodies must not supply `ownerUid` as authorization.
- Error responses use `application/problem+json` with a stable application `code`.
- Every response includes a server-generated `X-Request-Id`; caller-supplied request IDs are ignored.
- No endpoint accepts user-supplied provider credentials or executable scene markup.

Problem responses include `type`, `title`, `status`, `code`, `detail`, and `requestId`. Authentication failures never include the rejected token or provider error text.

```json
{
  "type": "about:blank",
  "title": "Unauthorized",
  "status": 401,
  "code": "invalid_token",
  "detail": "The bearer token is invalid or expired.",
  "requestId": "f12b8ca7-1646-4851-9e63-f743cf79d041"
}
```

### Common headers

```http
Authorization: Bearer <firebase-id-token>
Content-Type: application/json
Accept: application/json
```

For generation creation:

```http
Idempotency-Key: <client-generated-opaque-key>
```

The key should be random, unique per deliberate generation action, and reused only when retrying that same HTTP request after a network failure. The server stores only a hash. Reusing a key with different generation settings returns `409 idempotency_key_conflict`.

## 3. Authentication and authorization

- All `/v1` endpoints require a valid Firebase ID token except `GET /v1/healthz`.
- API verifies token signature, issuer, audience, and expiry before reading request resources.
- The API obtains the user UID only from the verified token. Firebase Admin uses Application Default Credentials and the configured Firebase project ID.
- Every project, plan, review, generation, and artifact access performs an owner check against the authenticated UID.
- A request for an ID belonging to another account returns `404 not_found` to avoid confirming that the resource exists.
- API route handlers use `requireAuthenticatedUser(request)` to obtain the verified user and `requireResourceOwner(request, ownerUid)` after loading a resource. The owner helper returns the authenticated user on success and treats missing/malformed or foreign owner IDs as the same generic `404 not_found`.
- CORS is restricted to the configured local, staging, and production web origins.
- API keys for Gemini, TTS, and storage are only used by backend services.

## 4. Resource shapes

These are public API views, not direct Firestore document dumps. Internal fields such as owner UID, provider error bodies, object keys, idempotency hashes, and worker diagnostics are excluded.

The shared TypeScript API views are defined in [`packages/contracts/src/index.ts`](./packages/contracts/src/index.ts). They deliberately omit Firestore-only fields such as `ownerUid`, `schemaVersion`, and `isDeleted`. API timestamps are RFC 3339 UTC strings.

### 4.1 Project

```json
{
  "id": "prj_7gQ2...",
  "title": "Binary search explained",
  "brief": {
    "versionId": "brf_01J...",
    "revision": 2,
    "description": "Explain binary search with a small sorted array example.",
    "targetDurationSeconds": 60,
    "language": "en",
    "voiceId": "en-IN-Neural2-A",
    "visualStyleId": "diagram-v1"
  },
  "workflowStage": "plan_ready",
  "latestReviewId": "rev_A3...",
  "latestPlanId": "pln_P9...",
  "approvedPlanId": null,
  "currentGenerationId": null,
  "createdAt": "2026-11-28T10:30:00Z",
  "updatedAt": "2026-11-28T10:35:00Z"
}
```

### 4.2 Review

```json
{
  "id": "rev_A3...",
  "briefVersionId": "brf_01J...",
  "status": "completed",
  "summary": "The explanation is understandable; consider adding a stopping condition.",
  "findings": [
    {
      "id": "finding_01",
      "category": "completeness",
      "severity": "suggestion",
      "message": "Explain what happens when the target is not in the array.",
      "suggestedQuestion": "Should the video show the not-found case?",
      "disposition": "pending"
    }
  ],
  "createdAt": "2026-11-28T10:35:00Z",
  "completedAt": "2026-11-28T10:35:08Z"
}
```

Allowed review finding categories: `clarity`, `completeness`, `possible_accuracy_issue`. Allowed severity: `note`, `suggestion`, `concern`. Disposition: `pending`, `accepted`, `dismissed`. Review status: `queued`, `running`, `completed`, `failed`. Summary is 1–500 Unicode code points; there are at most 12 findings; each message is 1–500 code points, suggested question at most 300, and suggested rewrite at most 1,000. Optional suggestion fields may be omitted or empty, in which case they are omitted after normalization. Unknown fields and unsupported enum values are rejected. Review findings are advisory; the API must not claim that a concern is a verified fact-check.

The shared runtime schema and types are exported by `@sketchtalk/contracts/reviewPolicy`. The reviewer output shape contains `summary` and model-authored finding content; the server assigns finding IDs and initializes each disposition to `pending` before persisting the `ReviewResource`.

### 4.3 Plan

```json
{
  "id": "pln_P9...",
  "version": 1,
  "briefVersionId": "brf_01J...",
  "reviewId": "rev_A3...",
  "status": "draft",
  "scriptText": "Binary search finds a value by repeatedly checking the middle of a sorted list...",
  "estimatedDurationSeconds": 58,
  "sceneSchemaVersion": 1,
  "contentHash": "sha256:...",
  "scenes": [
    {
      "sceneId": "scene-01",
      "order": 1,
      "durationSeconds": 7,
      "narrationText": "Start with a sorted list and the value you want to find.",
      "captionText": "Find a value in a sorted list",
      "visual": {
        "type": "array_search",
        "title": "Find the target",
        "items": ["4", "9", "13", "21", "28"],
        "highlightIndexes": [],
        "pointers": []
      }
    }
  ],
  "createdAt": "2026-11-28T10:38:00Z",
  "approvedAt": null
}
```

The current scene schema is version 1 and is implemented in `@sketchtalk/contracts/scenePolicy`. Its visual discriminators are `title_card`, `concept_map`, `process_flow`, `array_search`, and `story_scene`. Titles are limited to 80 Unicode code points, subtitles to 160, and diagram labels to 48. Concept maps allow 2–8 uniquely identified nodes and 1–10 connections between existing nodes; process flows allow 2–6 steps and one active step index; array-search diagrams allow 2–12 text items, unique highlighted indexes, and up to three labeled pointers. A story scene accepts one or two named characters from the built-in character, emotion, environment, action, and prop allowlists. Unknown fields, out-of-range indexes, and unsupported visual types are rejected by the shared parser. Never accept raw HTML, JavaScript, CSS, SVG strings, shell commands, or arbitrary URLs as visuals.

The actions `fly`, `land`, `reach`, `pick_up`, `drop`, and `drink` each require a single crow. Use `none` for flight, `pebble` for picking up, and `pot` for the other four actions. These actions extend scene schema version 1 without changing how existing scenes are validated.

### 4.4 Generation

```json
{
  "id": "gen_V2...",
  "planId": "pln_P9...",
  "status": "running",
  "stage": "rendering_scenes",
  "progressPercent": 42,
  "attemptCount": 1,
  "retryable": false,
  "costEstimateUsd": 0.15,
  "artifact": null,
  "error": null,
  "createdAt": "2026-11-28T10:42:00Z",
  "updatedAt": "2026-11-28T10:42:20Z",
  "completedAt": null
}
```

Allowed status: `queued`, `running`, `ready`, `failed`, `artifact_deleted`. Allowed stage: `queued`, `generating_audio`, `rendering_scenes`, `assembling`, `uploading`, `verifying`, `complete`. Progress is an estimate, not a time guarantee.

When ready, `artifact` contains user-safe metadata (filename, MIME type, byte size, dimensions, duration, expiration time), but not the object key or a permanent public URL.

## 5. Endpoints

### 5.1 Health

#### `GET /v1/healthz`

Public liveness/readiness endpoint. It must not disclose provider configuration, environment variables, or user data.

**Response — `200 OK`**

```json
{ "status": "ok", "version": "1.0.0" }
```

### 5.2 List projects

#### `GET /v1/projects?limit=20&cursor=<opaque>`

Returns only the authenticated user's non-deleted projects, ordered by `updatedAt` descending and then project ID ascending as a stable tie-breaker.

| Parameter | Rules |
| --- | --- |
| `limit` | Optional integer, default 20, maximum 50. |
| `cursor` | Optional opaque cursor from the previous response. |

`limit` may be supplied once; values must be positive integers from 1 through 50. A cursor must be passed through unchanged and is scoped to the authenticated user's project collection. Malformed or repeated pagination parameters return `422 validation_failed`.
The matching composite index is maintained in [`infra/firebase/firestore.indexes.json`](./infra/firebase/firestore.indexes.json); deploy it before enabling this query against a production Firestore database.

**Response — `200 OK`**

```json
{
  "items": [
    {
      "id": "prj_7gQ2...",
      "title": "Binary search explained",
      "workflowStage": "plan_ready",
      "targetDurationSeconds": 60,
      "updatedAt": "2026-11-28T10:35:00Z"
    }
  ],
  "nextCursor": null
}
```

### 5.3 Create project

#### `POST /v1/projects`

Creates a project and its first immutable brief version in one database transaction.

**Request**

```json
{
  "title": "Binary search explained",
  "description": "Explain binary search with a small sorted array example.",
  "targetDurationSeconds": 60,
  "language": "en",
  "voiceId": "en-IN-Neural2-A",
  "visualStyleId": "diagram-v1"
}
```

`title` may be omitted; the server derives a short title from the first sentence (up to 10 words/80 characters). `language`, `voiceId`, and `visualStyleId` may use server defaults if omitted: `en`, `en-IN-Neural2-A`, and `diagram-v1`. The alternate supported voice ID is `en-US-Neural2-A`. Voice IDs are provisional until the narration feasibility step. `description` is required and trimmed; it must contain 1–10,000 Unicode code points. Duration is required and must be `30`, `60`, or `90`. Unknown request fields are rejected. A successful create writes the project and brief revision 1 atomically under the UID from the verified token.

**Response — `201 Created`** for a new plan; `200 OK` when returning the current cached plan.

Returns a Project resource with `brief.versionId` and `brief.revision` set to `1`.

### 5.4 Get project

#### `GET /v1/projects/{projectId}`

Returns the project summary and current brief, plus IDs and summaries for the latest review, plan, and generation where available.

Returns `404 not_found` for a missing, deleted, or non-owned project. The lookup is scoped under the verified user's collection, and the current brief version is loaded through the project's stored version pointer.

**Response — `200 OK`**

```json
{
  "id": "prj_7gQ2...",
  "title": "Binary search explained",
  "brief": {
    "versionId": "brf_01J...",
    "revision": 1,
    "description": "Explain binary search with a small sorted array example.",
    "targetDurationSeconds": 60,
    "language": "en",
    "voiceId": "en-IN-Neural2-A",
    "visualStyleId": "diagram-v1"
  },
  "workflowStage": "draft",
  "latestReviewId": null,
  "latestPlanId": null,
  "approvedPlanId": null,
  "currentGenerationId": null,
  "createdAt": "2026-11-28T10:30:00Z",
  "updatedAt": "2026-11-28T10:30:00Z"
}
```

### 5.5 Rename project

#### `PATCH /v1/projects/{projectId}`

Renames the project without creating a brief version or changing the brief's historical title. Only the project's current title and `updatedAt` are changed.

**Request**

```json
{ "title": "Binary search with examples" }
```

The body must contain only `title`. It is trimmed, required, limited to 120 Unicode code points, and cannot contain control characters. The user must own a non-deleted project.

**Response — `200 OK`**

```json
{
  "id": "prj_7gQ2...",
  "title": "Binary search with examples",
  "updatedAt": "2026-11-28T10:45:00Z"
}
```

Missing, deleted, and non-owned projects return the same `404 not_found`. Invalid titles return `422 validation_failed`.

### 5.6 Update brief/settings

#### `PUT /v1/projects/{projectId}/brief`

Creates a new immutable brief version and moves the project pointers to it. This endpoint replaces all brief/settings fields, avoiding ambiguous partial updates. Project title changes use `PATCH /v1/projects/{projectId}` and do not create a brief version.

The write is atomic: the new snapshot is created and the project pointer/revision/settings are updated in one Firestore transaction. The project returns to `draft`; review, plan, approval, and current-generation pointers are cleared because they refer to the previous brief. Previous brief snapshots and generation records remain stored as history. This operation is triggered by an explicit user save; drafts are not written per keystroke.

**Request**

```json
{
  "expectedRevision": 1,
  "description": "Explain binary search and show what happens when the target is absent.",
  "targetDurationSeconds": 60,
  "language": "en",
  "voiceId": "en-US-Neural2-A",
  "visualStyleId": "diagram-v1"
}
```

**Response — `200 OK`**

Returns the updated Project resource with a new `brief.versionId` and incremented `brief.revision`. The prior review and approval no longer apply to the current brief.

`expectedRevision` is required and must equal the project's current brief revision. If another tab has saved a newer revision, the API returns `409 stale_brief` without writing a new version.

Missing, deleted, and non-owned projects return the same `404 not_found`; malformed bodies or unsupported options return `422 validation_failed`; database failures return a safe `503`.

### 5.7 Delete project

#### `DELETE /v1/projects/{projectId}`

Soft-deletes the authenticated user's project in a Firestore transaction. The project is marked `isDeleted: true`, `workflowStage: "deleted"`, and receives server timestamps for `deletedAt` and `updatedAt`. It immediately disappears from `GET /v1/projects`; detail and rename calls return the same generic 404 as a missing project. Repeated deletion also returns 404. A durable cleanup job is scheduled to permanently purge the project's private media and Firestore tree after a 30-day recovery period. Cleanup status is available from `GET /v1/project-deletions/{projectId}`.

**Response — `200 OK`**

```json
{
  "id": "prj_7gQ2...",
  "workflowStage": "deleted",
  "deletedAt": "2026-11-28T11:00:00Z",
  "cleanupStatus": "scheduled",
  "purgeAfter": "2026-12-28T11:00:00Z"
}
```

Missing, deleted, and non-owned projects return the same `404 not_found`. Missing authentication returns 401. A Firestore failure returns a safe 503.

#### `GET /v1/project-deletions/{projectId}`

Returns the authenticated owner's cleanup status, including `scheduled`, `processing`, or `completed`, attempt count, retention deadline, and safe error code. Jobs and projects belonging to other users return the same generic 404.

```json
{
  "id": "prj_7gQ2...",
  "status": "scheduled",
  "requestedAt": "2026-11-28T11:00:00Z",
  "purgeAfter": "2026-12-28T11:00:00Z",
  "attemptCount": 2,
  "nextAttemptAt": "2026-12-29T11:00:00Z",
  "lastErrorCode": "media_cleanup_not_configured",
  "completedAt": null
}
```

### 5.8 Review brief

#### `POST /v1/projects/{projectId}/reviews`

Runs an advisory review against a specific brief version. If `briefVersionId` is omitted, the current version is used. By default, the API may return the latest completed review for that version; set `force: true` to request a fresh paid model call.

The request can include the current `briefVersionId` and `force` (default `false`). A version that is no longer current returns `409 stale_brief`. Cached completed review results for the current version return `200`; a new result returns `201`. A stale result created while the brief changes may be retained for history, but returns `isCurrent: false` and does not change `latestReviewId` or workflow stage. Only a current review updates `latestReviewId` and moves the project to `needs_review`.

The API creates a transactional per-brief in-flight reservation before calling a provider. Concurrent requests for that brief receive `409 review_in_progress` and do not start a second model call; retry after the in-flight request completes to receive the cached result. Provider failures release the in-flight quota reservation. Failed attempts are counted separately and capped at 60 per user per UTC day to bound repeated retries.

**Request**

```json
{
  "briefVersionId": "brf_01J...",
  "force": false
}
```

**Response — `201 Created`** for a new review; `200 OK` if returning a cached review.

```json
{
  "review": {
    "id": "rev_A3...",
    "briefVersionId": "brf_01J...",
    "status": "completed",
    "summary": "The explanation is understandable; consider adding a stopping condition.",
    "findings": [
      {
        "id": "finding_01",
        "category": "completeness",
        "severity": "suggestion",
        "message": "Explain what happens when the target is not in the array.",
        "suggestedQuestion": "Should the video show the not-found case?",
        "disposition": "pending"
      }
    ],
    "createdAt": "2026-11-28T10:35:00Z",
    "completedAt": "2026-11-28T10:35:08Z"
  },
  "cached": false,
  "isCurrent": true
}
```

If the selected version is no longer current, the review may still be saved for history, but the project must not move to a reviewed state for the new brief. Live Gemini mode is explicitly selected through server configuration; mock mode is the default. Live review requires a configured API key and paid-service acknowledgement, permits at most 20 Gemini calls per user per UTC day, caps generated output at 1,000 tokens, and does not enable search grounding. `429 review_daily_limit` indicates the per-user cap was reached. Provider and Firestore errors are returned without upstream messages or user content.

### 5.9 Update suggestion disposition

#### `PATCH /v1/projects/{projectId}/reviews/{reviewId}/findings/{findingId}`

Stores the user's response to one suggestion; it does not alter the original finding text.

**Request**

```json
{ "disposition": "accepted" }
```

Allowed values: `accepted`, `dismissed`, `pending`.

**Response — `200 OK`**

```json
{
  "reviewId": "rev_A3...",
  "findingId": "finding_01",
  "disposition": "accepted",
  "updatedAt": "2026-11-28T10:36:00Z"
}
```

Accepting a suggestion does not silently edit the brief. The user edits the text explicitly, creating a new brief version.

### 5.10 Get review

#### `GET /v1/projects/{projectId}/reviews/{reviewId}`

Loads a previously completed review and its current user dispositions so a reopened project can show the review state.

**Response — `200 OK`**

Returns `{ "review": <Review resource>, "isCurrent": true|false }`. `isCurrent` is true only when the review references the project's current brief version. The API returns `404 not_found` for an unknown review or one outside the authenticated user's project.

### 5.11 Generate plan

#### `POST /v1/projects/{projectId}/plans`

Creates a narration script and ordered scene-outline draft from the specified current brief version. A review ID may be included as advisory context. The local mock is the default provider. This call is synchronous in v1; the API validates the result against scene schema v1 before storing it.

**Request**

```json
{
  "briefVersionId": "brf_01J...",
  "reviewId": "rev_A3...",
  "force": false
}
```

**Response — `201 Created`**

Returns `{ "plan": <Plan resource>, "cached": boolean, "isCurrent": boolean }`. `force: true` requests a new draft instead of returning the latest draft for the same current brief. Concurrent live generation requests for one brief return `409 plan_in_progress`. Before saving, the API compares the current brief and latest plan pointer with the values captured before generation. If either changed, it saves the result as non-current history and returns `isCurrent: false`, without replacing the current pointer. Plan version counters are scoped to the brief version. Live mode is opt-in through `PLAN_GENERATION_PROVIDER=gemini`, `GEMINI_API_KEY`, and `PLAN_GENERATION_PAID_SERVICE_CONFIRMED=true`; it caps successful calls at 5 per user per UTC day and total attempts at 20. Live prompts are limited to the brief, target duration, and optional review summary; search grounding is disabled; output is capped at 4,000 tokens and parsed against the shared scene/plan schemas. Token use and estimated cost are saved in a content-free usage event. No live provider request is made unless these server settings are explicitly enabled.

The plan resource includes its ID/version, source brief and optional review IDs, `draft`/`approved`/`superseded` status, narration script, server-derived duration estimate, ordered scenes, scene schema version, server-generated content hash, timestamps, and provider/model identifiers. Provider identifiers do not expose credentials.

Pass the optional boolean `artwork: true` to create a generated artwork draft. The first version supports 30-second projects with one character, one handheld prop, one setting, and four ordered beats. Each `artwork_scene` has a `title`, `artworkSetId`, `artworkHash`, and `beat` of `notice`, `reach`, `lift`, or `react`. The plan hash binds the artwork manifest. Edits may update the narration, captions, titles, and durations while keeping the asset references and beat order. Unsupported briefs return `422 artwork_brief_unsupported`. An unavailable service returns `503 artwork_unavailable`.

Authenticated clients can check `GET /v1/artwork/capability` for a `mode` of `fixture`, `gemini`, or `null`. A project owner can request a private PNG from `GET /v1/projects/{projectId}/artwork/{setId}/{role}`. Roles are `background`, `prop`, `notice`, `reach`, `hold`, and `react`.

### 5.12 Get plan

#### `GET /v1/projects/{projectId}/plans/{planId}`

**Response — `200 OK`**

Returns `{ "plan": <Plan resource>, "isCurrent": boolean }`. Returns `404` if the plan does not belong to the authenticated user/project.

### 5.13 Save plan edits as a new version

#### `POST /v1/projects/{projectId}/plans/{planId}/revisions`

Creates a new plan version from user edits. The original remains available in history and is marked `superseded` when appropriate. Full editable content is sent so the server can validate it as one coherent plan.

**Request**

```json
{
  "scriptText": "Binary search checks the middle item, then keeps only the half that could contain the target.",
  "expectedVersion": 1,
  "scenes": [
    {
      "sceneId": "scene-01",
      "order": 1,
      "durationSeconds": 60,
      "narrationText": "Start with a sorted list and the target value.",
      "captionText": "A sorted list and a target",
      "visual": {
        "type": "array_search",
        "title": "Find the target",
        "items": ["4", "9", "13", "21", "28"],
        "highlightIndexes": [],
        "pointers": [{ "index": 2, "label": "middle" }]
      }
    }
  ]
}
```

**Response — `201 Created`**

Returns `{ "plan": <new Plan resource>, "isCurrent": true }` with incremented `version`, a new `id` and `contentHash`, and `status: "draft"`. Approval does not carry over.

`expectedVersion` is required and must equal the current plan version. Stale edits return `409 stale_plan`. The API recalculates narration duration and content hash; client values cannot override either.

### 5.14 Approve plan

#### `POST /v1/projects/{projectId}/plans/{planId}/approve`

Approves the exact current plan content hash. The API recomputes the hash from the saved brief version, schema version, current visual style, script, and scenes inside the approval transaction; it rejects a plan whose stored content has drifted. If the server-estimated narration length differs from the selected video duration by more than `max(10 seconds, 25% of target)`, explicit user acknowledgement is also required.

**Request**

```json
{ "contentHash": "sha256:...", "acknowledgeNarrationTimingMismatch": true }
```

**Response — `200 OK`**

The plan is marked `approved` and the project stage becomes `approved`. Approval applies only to the exact current plan/hash; changes require a new plan version and new approval.

```json
{
  "plan": { "id": "pln_P9...", "version": 1, "status": "approved", "contentHash": "sha256:..." },
  "approvedAt": "2026-11-28T10:40:00Z"
}
```

Return `409 plan_hash_mismatch` if the plan changed since the review page was loaded. The server must reject approval if the plan references a stale brief version or fails scene validation.

### 5.15 Create generation

#### `POST /v1/projects/{projectId}/generations`

Creates one asynchronous video-generation job. Requires an approved plan and an `Idempotency-Key` header.

**Request**

```json
{
  "planId": "pln_P9...",
  "planHash": "sha256:...",
  "output": {
    "format": "mp4",
    "width": 1280,
    "height": 720,
    "frameRate": 24
  }
}
```

For the MVP, output settings must match the supported profile. Clients cannot request arbitrary dimensions, codecs, or frame rates.

**Response — `202 Accepted`**

```json
{
  "generation": {
    "id": "gen_V2...",
    "planId": "pln_P9...",
    "status": "queued",
    "stage": "queued",
    "progressPercent": 0,
    "attemptCount": 0,
    "retryable": false,
    "demoMode": true,
    "artifact": null,
    "error": null,
    "createdAt": "2026-11-28T10:42:00Z",
    "updatedAt": "2026-11-28T10:42:00Z",
    "completedAt": null
  },
  "statusUrl": "/v1/projects/prj_7gQ2.../generations/gen_V2..."
}
```

Repeat with the same idempotency key and same request returns the original generation (normally `200 OK`); same key with a different request returns `409 idempotency_key_conflict`. Quota rejection happens before a paid provider call.

### 5.16 Get generation status

#### `GET /v1/projects/{projectId}/generations/{generationId}`

**Response — `200 OK`**

Returns the Generation resource. Polling guidance: start at 2 seconds and back off to a maximum of 10 seconds while status is `queued` or `running`; stop when terminal (`ready`, `failed`, `artifact_deleted`). A future version may use server-sent events, but polling is sufficient for MVP.

The response is validated against the shared `GenerationResource` contract in `packages/contracts/generationPolicy.js`. Statuses are `queued`, `running`, `ready`, `failed`, and `artifact_deleted`. Stages are `queued`, `narrating`, `captioning`, `rendering`, `assembling`, `uploading`, `verifying`, and `complete`. `attemptCount` is bounded to three. Errors use an allowlisted code and fixed safe message. `demoMode: true` indicates local generation without cloud TTS. After the worker claims a local job, optional `localNarration: "macos"` indicates that it selected macOS speech synthesis. Completed local generations without this field have silent audio. Completed artifact metadata contains filename, `video/mp4` MIME type, byte size, duration, dimensions, SHA-256 checksum, and private WebVTT caption metadata. Storage object keys, signed URLs, and provider diagnostics are never included in this resource.

### 5.17 Get preview/download URL

#### `POST /v1/projects/{projectId}/generations/{generationId}/download-url`

Requires owner access and generation status `ready`.

**Request**

```json
{ "purpose": "preview" }
```

Allowed purpose: `preview` or `download`.

**Response — `200 OK`**

```json
{
  "url": "https://api.example.com/media/{opaque-token}",
  "captionsUrl": "https://api.example.com/media/{opaque-caption-token}",
  "expiresAt": "2026-11-28T11:05:00Z",
  "filename": "binary-search-explained.mp4",
  "mimeType": "video/mp4",
  "byteSize": 5529662
}
```

The API verifies ownership before issuing both URLs. They are signed API-proxy URLs, expire after five minutes, and must not be logged or stored in Firestore. Range requests are supported for video playback. The client requests a new URL when it expires. Production must configure `PUBLIC_API_BASE_URL` and a 32+ byte `GENERATION_MEDIA_SIGNING_SECRET`; local development uses `http://127.0.0.1:8081`.

### 5.18 Delete generated video only

#### `DELETE /v1/projects/{projectId}/generations/{generationId}/artifact`

Immediately tombstones the artifact and enqueues private object-prefix deletion; retains the project, brief/review/plan, usage ledger, and generation history. The media cleanup worker retries failed storage deletions.

**Response — `204 No Content`**

Returns `404` if the resource is not owned by the caller or has no completed artifact. Repeated deletion does not expose another user's resource.

### 5.19 Account deletion

#### `GET /v1/account/deletion`

Returns the signed-in account deletion state: `active`, `scheduled`, or `processing`, with nullable ISO `requestedAt` and `purgeAfter` timestamps. This endpoint remains available after a deletion request so the user can review or cancel during the grace period.

#### `POST /v1/account/deletion`

Schedules account deletion after a 30-day recovery window and blocks normal product API calls. Returns `202` with `status: scheduled`, `requestedAt`, and `purgeAfter`. Repeated requests while already scheduled return the existing schedule.

#### `DELETE /v1/account/deletion`

Cancels a scheduled deletion during the 30-day recovery window, reactivates the account, and returns `204`. Returns `409 account_deletion_processing` once the irreversible cleanup job has started.

At the deadline, a scheduled worker removes private media and server-side queue/lookup records, recursively deletes user Firestore data, and deletes the Firebase Authentication identity last. Failed cleanup is retried; Firebase Auth deletion occurs only after data cleanup succeeds.

### 5.20 Video feedback

#### `GET /v1/projects/{projectId}/generations/{generationId}/feedback`

Returns `{ "feedback": null }` or the authenticated owner's saved `{ "rating": 1, "category": "overall" }`. Foreign/missing projects and generations return the standard generic 404.

#### `POST /v1/projects/{projectId}/generations/{generationId}/feedback`

Accepts only integer `rating` 1–5 and `category` `overall`, `narration`, `visuals`, `captions`, or `technical`. A user can update their rating for the same ready video. Free text is not accepted. Returns `200 { "status": "recorded" }`.

### 5.21 Idea Studio chat

#### `POST /v1/projects/{projectId}/idea-chat`

Requires Firebase authentication and project ownership. Sends a short, in-memory conversation plus the current saved project title, description, and target duration to the configured idea assistant. Chat messages are not written to Firestore. When `IDEA_ASSISTANT_PROVIDER=gemini`, the prompt is sent to Google Gemini using the server-only `GEMINI_API_KEY`; this provider switch is independent from brief review and plan generation. Gemini calls are capped at 20 attempts per user per UTC day. Provider requests use structured JSON output, no search grounding, and no more than 1,200 output tokens.

**Request**

```json
{
  "messages": [
    { "role": "user", "content": "I want a fun fable for children around 10." },
    { "role": "assistant", "content": "Would you like a classic fable or a new story?" },
    { "role": "user", "content": "Give me three classic-inspired directions." }
  ]
}
```

Messages alternate roles, contain 1–1,200 trimmed Unicode code points each, and the request contains at most 40 messages (up to 20 back-and-forth turns), ending in a user message. The API accepts at most three ideas.

**Response — `200 OK`**

```json
{
  "reply": "Here are a few directions you could take.",
  "ideas": [
    { "title": "The patient crow", "description": "Tell a child-friendly story about a thirsty crow who solves a problem one pebble at a time." }
  ]
}
```

The local mock provider is the default. User-provided chat text is not logged or persisted by SketchTalk. Operators must explain the configured provider’s data terms before enabling it. Web Speech recognition is browser-dependent; recognized text is inserted into the composer and is not sent until the user submits it.

## 6. Common validation rules

- `description`: required on project create and brief replacement; maximum 10,000 Unicode code points after trimming; reject empty text.
- `title`: maximum 120 Unicode code points after trimming; no control characters. If omitted on project create, derive it from the description and sanitize control characters.
- `targetDurationSeconds`: integer enum `30`, `60`, `90` only; the project-create API requires a value.
- `language`: `en` only for MVP; default `en`.
- `voiceId` and `visualStyleId`: must match server-side allowlists; unknown values return `422 unsupported_option`.
- MVP voice allowlist: `en-IN-Neural2-A` (Indian English) and `en-US-Neural2-A` (US English), provisional pending TTS feasibility; default `en-IN-Neural2-A`.
- MVP visual style allowlist: `diagram-v1` (animated diagrams); this is the default.
- Plan script: 1–12,000 Unicode code points; narration per scene 1–1,600; caption per scene 1–300; visual title 1–80, subtitle 1–160, diagram labels 1–48.
- Scene count: 1–12. Scene IDs are unique within a plan; order is contiguous from 1; scene durations are whole seconds from 1–90 and total within the greater of 3 seconds or 15% of the target duration.
- Visual payload: schema version and discriminated `type` must be allowlisted. Enforce payload size, node/item count, string length, and safe numeric ranges.
- `contentHash`: computed by server from canonicalized plan content/settings; server ignores a client-computed hash except when checking approval/version staleness.
- Do not silently truncate user text, narration, scenes, or captions.

These MVP limits, option labels, and default settings are defined in [`packages/contracts/briefPolicy.js`](./packages/contracts/briefPolicy.js) and consumed by the web client and API. Rendering and provider-specific limits can be revisited after the renderer and voice provider feasibility steps.

## 7. Errors

Error envelope:

```json
{
  "type": "about:blank",
  "title": "Validation failed",
  "status": 422,
  "code": "invalid_scene_schema",
  "detail": "Scene 3 uses an unsupported visual type.",
  "requestId": "req_01J...",
  "fieldErrors": [
    { "field": "scenes[2].visual.type", "code": "unsupported_value" }
  ],
  "retryAfterSeconds": null
}
```

| HTTP status | Code | When to use |
| --- | --- | --- |
| `400` | `malformed_request` | Invalid JSON or malformed path/query values. |
| `401` | `unauthenticated` | Missing, expired, invalid, or wrong-audience Firebase token. |
| `403` | `account_deletion_pending` | Normal API access is paused while account deletion is scheduled; account deletion status/cancel endpoints remain available. |
| `404` | `not_found` | Missing resource or resource not owned by caller. |
| `409` | `plan_not_approved` | Generation requested before approval. |
| `409` | `plan_hash_mismatch` | Approval hash does not match the recomputed hash of current saved plan content. |
| `409` | `stale_plan` | Plan edit targets an older plan revision or stale brief. |
| `409` | `plan_in_progress` | A live plan request is already running for this brief version. |
| `409` | `plan_reservation_lost` | The live plan generation reservation expired or changed before it could be settled. |
| `409` | `plan_not_draft` | Only a saved draft can be approved. |
| `409` | `stale_brief` | Review request targets a saved version that is no longer current. |
| `409` | `review_in_progress` | A provider review is already running for the requested brief version. |
| `409` | `generation_in_progress` | A conflicting generation is already active. |
| `409` | `idempotency_key_conflict` | Same key used with a different request body. |
| `409` | `artifact_not_ready` | Delete or download requested before artifact is ready. |
| `409` | `account_deletion_processing` | Account deletion has passed its cancellation window and cleanup has started. |
| `413` | `request_too_large` | Brief or plan exceeds configured size. |
| `422` | `validation_failed` | Field or cross-resource validation failed. |
| `422` | `narration_timing_acknowledgement_required` | Estimated narration length is outside the broad target tolerance; user acknowledgement is required to approve. |
| `422` | `unsupported_option` | Voice, language, output profile, or scene type not supported. |
| `429` | `quota_exceeded` | Per-user generation or provider budget limit reached. |
| `429` | `generation_cost_limit` | Per-video estimated TTS cost exceeds the configured cap. |
| `429` | `spend_limit_exceeded` | Per-user or global monthly estimated spend cap would be exceeded. |
| `429` | `review_daily_limit` | Live Gemini successful reviews plus in-flight reservations reached the per-user UTC daily cap. |
| `429` | `review_daily_attempt_limit` | Repeated live review attempts reached the per-user daily retry cap. |
| `429` | `plan_daily_limit` | Successful live plan generations plus reservations reached the per-user UTC daily cap. |
| `429` | `plan_daily_attempt_limit` | Live plan generation attempts reached the per-user UTC daily cap. |
| `429` | `rate_limited` | Request rate exceeded; include `Retry-After`. |
| `502` | `provider_failed` | AI/TTS provider returned a non-retryable failure. |
| `502` | `plan_output_invalid` | Provider output did not match the saved plan and scene schema. |
| `503` | `provider_unavailable` | Provider temporarily unavailable; retry may be allowed. |
| `503` | `review_provider_unavailable` | Review provider is unavailable or not configured. |
| `503` | `plan_provider_unavailable` | Plan provider is unavailable or not configured. |
| `503` | `media_unavailable` | Media signing or delivery configuration is incomplete. |
| `504` | `provider_timeout` | Synchronous review/plan call exceeded deadline. |
| `500` | `internal_error` | Unexpected error; expose only a safe message and request ID. |

Do not return provider raw response bodies, stack traces, database paths, object keys, secrets, or user content in error messages.

## 8. Retry, idempotency, and concurrency

- Generation creation requires a client idempotency key. The database stores the key hash, request hash, and original generation ID.
- A generation retry endpoint is intentionally not separate in v1; retry uses `POST /generations` with a new idempotency key only after the existing job is terminal and the plan is unchanged.
- The worker internally retries transient failures within a bounded policy. The user sees a failed terminal generation plus a retryable flag if automatic attempts are exhausted.
- Review/plan requests may reuse a completed result for the same brief/review/schema by default; `force: true` means a new model call and possible additional cost.
- Only one active generation per project is allowed in the MVP.
- API returns `429` with `Retry-After` for rate/quota limitations and does not start billable provider work before quota reservation succeeds.

## 9. Data exposure and privacy

- API project/plan responses omit owner UID, internal usage event IDs, bucket names, object keys, and provider diagnostics.
- Download URLs are issued only after ownership checks and expire quickly.
- Logs contain request ID, resource IDs, operation, status, usage counts, latency, and safe error code; never log raw brief text, narration, tokens, signed URLs, or provider payloads.
- AI/TTS providers receive only the text required for their operation; user identity and email are not sent.
- CORS is allowlisted; all app traffic uses HTTPS.

## 10. Open contract decisions

1. Confirm whether AI review and plan generation remain synchronous in API v1 or move to `202 Accepted` operation resources if latency is poor.
2. Finalize exact scene visual union and limits after renderer selection.
3. Confirm voice IDs and default output profile after TTS comparison.
4. Confirm quota response behavior and user-facing monthly cap after the initial cost budget is set.
5. Decide whether project deletion is immediately permanent or has a recovery window.
6. Generate a machine-readable OpenAPI 3.1 spec after this human-readable contract is reviewed.

## 11. References

- [Database Design](./DATABASE_DESIGN.md)
- [Architecture Design](./ARCHITECTURE.md)
- [Firebase Admin ID-token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens)
- [Firebase Google sign-in for web](https://firebase.google.com/docs/auth/web/google-signin)
- [Cloud Tasks retry configuration](https://docs.cloud.google.com/tasks/docs/configure-retry-task)
- [Firebase Security Rules](https://firebase.google.com/docs/firestore/security/get-started)
