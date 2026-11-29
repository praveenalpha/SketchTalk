# SketchTalk — Database Design

**Status:** Database review draft  
**Date:** November 28, 2026  
**Database:** Cloud Firestore (proposed architecture choice)  
**Related documents:** [PRD](./PRD.md) · [Architecture Design](./ARCHITECTURE.md) · [Pipeline and Feasibility Spike](./PIPELINE_AND_FEASIBILITY.md) · [API Contracts](./API_CONTRACTS.md)

## 1. Purpose and scope

This document defines how the MVP stores account preferences, projects, brief revisions, AI reviews, editable plans, generation jobs, video artifact metadata, and cost/usage records.

It intentionally does **not** define HTTP request/response shapes. Those will be documented separately in the API contracts document after the database model is reviewed.

## 2. Database choice and design principles

The proposed database is Firestore because the MVP's primary records are user-owned documents and nested project artifacts. It supports owner-scoped project paths and fits the current Firebase Authentication direction.

Design principles:

- Keep project and generation data private to the signed-in owner.
- Store project metadata and structured content in Firestore; store video/audio binaries in object storage.
- Preserve meaningful brief and plan revisions so reviews and approvals always refer to the exact content used.
- Treat generation status in the database as durable state; a browser page is not the source of truth for a running job.
- Keep user content out of billing, event, and error records unless it is strictly needed for product behavior.
- Use server timestamps and validated enums for state transitions.
- Store pointers and small summaries in parent documents; keep versioned or growing data in subcollections.

## 3. Collection layout

```text
users/{uid}
  projects/{projectId}
    briefVersions/{briefVersionId}
    reviews/{reviewId}
    plans/{planId}
    generations/{generationId}
    generationIdempotency/{keyHash}
    planRequests/{briefVersionId}
    planVersionCounters/{briefVersionId}
    usageEvents/{usageEventId}
  generationMonthlyUsage/{yyyy-MM}
  generationGlobalMonthlyUsage/{yyyy-MM}
  reviewDailyUsage/{yyyy-MM-dd}
  projectDeletionJobs/{projectId}
  planDailyUsage/{yyyy-MM-dd}
generationQueue/{generationId}
generationLookup/{generationId}
generationMediaCleanupQueue/{generationId}
accountDeletionJobs/{uid}
productEvents/{eventId}
productFeedback/{generationId}
```

Firestore paths are private application records. Media objects live separately in private object storage; Firestore holds the object key and metadata only.

```mermaid
erDiagram
    USER ||--o{ PROJECT : owns
    USER ||--o{ MONTHLY_USAGE : has_quota
    PROJECT ||--o{ BRIEF_VERSION : preserves
    PROJECT ||--o{ REVIEW : receives
    BRIEF_VERSION ||--o{ REVIEW : reviewed_as
    PROJECT ||--o{ PLAN : contains_versions
    BRIEF_VERSION ||--o{ PLAN : source_for
    PLAN ||--o{ GENERATION : approved_input_for
    PROJECT ||--o{ GENERATION : produces
    GENERATION ||--o{ USAGE_EVENT : incurs
    PROJECT ||--o{ IDEMPOTENCY_KEY : deduplicates
```

### Why projects are nested under users

The path itself scopes project reads and writes to one account and naturally supports the dashboard query for a single user's projects. `ownerUid` is also stored on project and generation documents as an immutable ownership check for trusted backend code, logs, and object-key construction. It is never accepted from the client as proof of ownership.

## 4. Document schemas

Types below use Firestore concepts: `Timestamp`, `map`, `array`, and `null`. Required fields should be validated in the API before a write. Examples are illustrative, not API payload contracts.

### 4.1 `users/{uid}`

One small application profile/preferences record. Firebase Authentication remains the source of truth for Google identity and email.

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `schemaVersion` | number | Yes | Starts at `1`; used for data migrations. |
| `createdAt` | Timestamp | Yes | Set with Firestore `serverTimestamp()` on first sign-in and preserved on later updates. |
| `updatedAt` | Timestamp | Yes | Refreshed with Firestore `serverTimestamp()` when the profile is ensured. |
| `preferredVoiceId` | string | No | Optional UI default; must be from server-side allowlist. |
| `preferredLanguage` | string | Yes | MVP default `en`. |
| `accountState` | string enum | Yes | `active`, `deletion_requested`, `deleted`. |
| `creatorType` | string enum | No | Optional onboarding preference: `educator`, `developer`, `storyteller`, or `other`. Missing means skipped/not chosen. The owner may change it later. |
| `deletionRequestedAt` | Timestamp/null | No | Account deletion grace-period start; removed when a request is cancelled. |

Do not duplicate display name or email unless the UI needs a stable profile snapshot. Avoid storing Google access tokens or OAuth credentials.

### 4.2 `users/{uid}/projects/{projectId}`

Current project summary used by the dashboard and project editor. The current brief text is stored in the current `briefVersions` document, while this record carries pointers and settings.

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `schemaVersion` | number | Yes | Starts at `1`. |
| `ownerUid` | string | Yes | Must equal the `{uid}` path segment; immutable. |
| `title` | string | Yes | User-entered or model-suggested; at most 120 Unicode code points after trimming. |
| `currentBriefVersionId` | string | Yes | Points to the current brief snapshot. |
| `currentBriefRevision` | number | Yes | Monotonically increases when saved brief/settings change. |
| `targetDurationSeconds` | number enum | Yes | `30`, `60`, or `90`. |
| `language` | string | Yes | MVP allowlist: `en`. |
| `voiceId` | string | Yes | Provider voice ID from server-side allowlist. |
| `visualStyleId` | string | Yes | MVP default style, e.g. `diagram-v1`. |
| `workflowStage` | string enum | Yes | Dashboard projection; see state rules below. |
| `latestReviewId` | string/null | No | Must refer to a review of `currentBriefVersionId`. |
| `latestPlanId` | string/null | No | Latest plan draft. |
| `approvedPlanId` | string/null | No | Set only after explicit approval of a plan content hash. |
| `currentGenerationId` | string/null | No | Most recent generation, if any. |
| `isDeleted` | boolean | Yes | Soft-delete marker; excluded from dashboard. |
| `deletedAt` | Timestamp/null | No | Set when user deletes project. |
| `cleanupStatus` | string enum | No | `scheduled`, `processing`, or `completed`; reflects durable cleanup job progress. |
| `purgeAfter` | Timestamp/null | No | 30-day retention deadline after project deletion. |
| `createdAt` | Timestamp | Yes | Server timestamp. |
| `updatedAt` | Timestamp | Yes | Server timestamp; used for dashboard ordering. |

`workflowStage` is a denormalized dashboard field, not the only source of truth. It must be updated in the same transaction as the related brief/review/plan/generation pointer whenever possible. If inconsistent, derive the correct state from child documents and repair the summary.

The project `title` is the current user-facing name and can be renamed independently. Renaming updates only this project field and `updatedAt`; it does not rewrite immutable brief-version titles or create a new brief version.

Project deletion immediately hides the project using `isDeleted`, `deletedAt`, and `workflowStage: "deleted"`. It creates `users/{uid}/projectDeletionJobs/{projectId}` in the same transaction. A scheduled worker retains data for 30 days, then deletes private object prefixes, recursively purges Firestore subcollections and marks the job completed. Jobs use leases, attempt counts, safe error codes, and exponential retry; a storage failure keeps cleanup pending.

#### `users/{uid}/projectDeletionJobs/{projectId}`

Durable owner-scoped work item created atomically with soft-delete. It remains after the project tree is purged so the owner can inspect completion status.

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `ownerUid` | string | Yes | Authenticated owner; must match path. |
| `projectId` | string | Yes | Deleted project identifier. |
| `status` | enum | Yes | `scheduled`, `processing`, or `completed`. |
| `attemptCount` | number | Yes | Number of acquired worker leases. |
| `requestedAt` | Timestamp | Yes | Server timestamp at soft-delete. |
| `purgeAfter` | Timestamp | Yes | Request time plus 30 days. |
| `nextAttemptAt` | Timestamp | Yes | Due time or retry time. |
| `leaseUntil` | Timestamp/null | Yes | Worker lease expiry; expired work can be reclaimed. |
| `completedAt` | Timestamp/null | Yes | Set only after recursive Firestore deletion succeeds. |
| `lastErrorCode` | string/null | Yes | Safe code such as `cleanup_failed` or `media_cleanup_failed`; never provider details. |
| `updatedAt` | Timestamp | Yes | Updated on claim, retry, and completion. |

### `users/{uid}/planDailyUsage/{yyyy-MM-dd}`

Per-user UTC-day controls for live plan generation. Mock plan generation makes no external request and does not consume these limits.

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `successes` | number | Yes | Maximum 5 successful live plans per UTC day. |
| `inFlight` | number | Yes | Transactional reservations included in the success ceiling. |
| `attempts` | number | Yes | Maximum 20 provider attempts per UTC day, including failures. |
| `updatedAt` | Timestamp | Yes | Server update time; expire after the operational window. |

Suggested values: `draft`, `reviewing`, `needs_review`, `plan_ready`, `approved`, `generating`, `ready`, `failed`, `deleted`.

### `projects/{projectId}/briefVersions/{briefVersionId}`

Immutable snapshot of a saved brief and generation settings. A new snapshot is created when the user makes a meaningful saved change. Do not create a new version for every keystroke; the UI can debounce edits and save at stage transitions.

The explicit brief-save operation creates the next snapshot and updates `currentBriefVersionId`, `currentBriefRevision`, the project settings, workflow stage, and stale review/plan/approval/current-generation pointers in one Firestore transaction. Existing snapshots are never overwritten or deleted by a brief edit.

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `revision` | number | Yes | Increases for each saved brief version. |
| `description` | string | Yes | Typed or pasted user description; 1–10,000 Unicode code points after trimming. |
| `title` | string | Yes | Title associated with this revision; maximum 120 Unicode code points after trimming. |
| `targetDurationSeconds` | number enum | Yes | `30`, `60`, or `90`. |
| `language` | string | Yes | `en` in MVP. |
| `voiceId` | string | Yes | Selected English voice. |
| `visualStyleId` | string | Yes | Default animated-diagram style. |
| `contentHash` | string | Yes | Hash of normalized description/settings; project title is excluded because it can be renamed independently. |
| `createdAt` | Timestamp | Yes | Server timestamp. |
| `createdBy` | string | Yes | Firebase UID; must match owner. |

Keep old snapshots at least while their reviews/plans/generations are retained. This provides reproducibility and makes the source for a generated video auditable.

Project creation writes the parent project and revision-1 brief in one Firestore transaction. The API generates both opaque IDs, sets `createdBy` from the verified Firebase UID, and computes the initial `contentHash` server-side.

### 4.4 `projects/{projectId}/reviews/{reviewId}`

AI review result tied to one exact brief version. Review content is advisory, not a correctness guarantee.

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `briefVersionId` | string | Yes | Exact brief snapshot reviewed. |
| `briefRevision` | number | Yes | Convenient query/debug field. |
| `status` | string enum | Yes | `queued`, `running`, `completed`, `failed`. |
| `findings` | array of maps | Yes | Bounded set of suggestion objects. |
| `summary` | string | Yes | Short plain-language assessment. |
| `modelProvider` | string | On completion | e.g. `gemini`. |
| `modelId` | string | On completion | Exact model identifier. |
| `promptVersion` | string | On completion | Version of server-side instruction/schema. |
| `usageEventId` | string/null | No | Links to usage ledger record. |
| `safeErrorCode` | string/null | On failure | Never store provider secrets or raw prompt in error. |
| `createdBy` | string | Yes | Firebase UID of the owner who requested this review. |
| `createdAt` | Timestamp | Yes | Server timestamp. |
| `completedAt` | Timestamp/null | No | Set when complete or failed. |

Each finding has a stable ID, category (`clarity`, `completeness`, `possible_accuracy_issue`), severity (`note`, `suggestion`, `concern`), short explanation, optional suggested question/rewrite, and a user disposition (`accepted`, `dismissed`, `pending`) stored separately from the immutable model result if auditability is needed. Bound summaries to 500 Unicode code points, findings to 12, messages to 500, suggested questions to 300, and suggested rewrites to 1,000. MVP may store disposition in the review document while preserving original finding fields. `packages/contracts/reviewPolicy.js` provides the shared runtime validation and matching TypeScript declarations.

Do not represent a model finding as a verified fact-check. If factual verification is added later, model it as a separate sourced-check resource with source URLs, retrieval timestamp, and evidence status.

### 4.5 `projects/{projectId}/plans/{planId}`

One plan version containing narration and a constrained scene outline. Every meaningful user edit creates a new plan document; approved plan content is never silently overwritten.

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `version` | number | Yes | Increases within the project. |
| `briefVersionId` | string | Yes | Brief snapshot used to draft this plan. |
| `reviewId` | string/null | No | Review context used by the model. |
| `status` | string enum | Yes | `draft`, `approved`, `superseded`. |
| `scriptText` | string | Yes | Full narration. |
| `estimatedDurationSeconds` | number | Yes | Estimate from script words and target. |
| `scenes` | array of maps | Yes | 1–12 ordered scenes; narration/caption/visual fields are bounded by the shared plan policy. |
| `sceneSchemaVersion` | number | Yes | Renderer input schema version. |
| `contentHash` | string | Yes | Hash of script + scenes + renderer settings. |
| `modelProvider` | string/null | No | `local-mock` or `google-gemini` for generated drafts; null for user-authored revisions. |
| `modelId` | string/null | No | Model used to draft this version, if any. |
| `createdAt` | Timestamp | Yes | Server timestamp. |
| `createdBy` | string | Yes | Owner UID. |
| `approvedAt` | Timestamp/null | No | Set only for exact hash approved by user. |
| `approvedBy` | string/null | No | Must equal project owner. |

The service stores `promptVersion` and `approvedBy` as operational fields in addition to the public Plan resource fields. Plan content hashes use canonical `[briefVersionId, sceneSchemaVersion, visualStyleId, scriptText, scenes]` data and are recalculated by the API for every generated draft and user-authored revision. Changing the current plan clears `approvedPlanId` and `currentGenerationId` but preserves older plan and generation records for history.

### `projects/{projectId}/planRequests/{briefVersionId}`

Live-provider in-flight reservation keyed by the brief version. A transaction prevents concurrent duplicate paid calls for the same brief. The reservation has a short lease and only application-controlled status/error codes; it does not store brief text or provider responses.

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `status` | enum | Yes | `running`, `completed`, or `failed`. |
| `requestId` | string | Yes | Random reservation identifier used to settle only the active request. |
| `briefVersionId` | string | Yes | Exact version being planned. |
| `leaseUntil` | Timestamp | Yes | A stale request can be retried after expiry. |
| `startedAt` | Timestamp | Yes | Server timestamp. |
| `updatedAt` | Timestamp | Yes | Server timestamp. |
| `planId` | string/null | On success | Resulting plan identifier. |
| `safeErrorCode` | string/null | On failure | Application-controlled failure code. |

### `projects/{projectId}/planVersionCounters/{briefVersionId}`

Per-brief-version monotonically increasing counter. It prevents old in-flight generation results from shifting the visible version sequence for a newer brief. The counter is read and incremented transactionally with every saved plan, including stale historical results.

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `briefVersionId` | string | Yes | Brief version whose plan sequence is counted. |
| `lastVersion` | number | Yes | Last allocated plan version for this brief. |
| `updatedAt` | Timestamp | Yes | Server timestamp. |

Suggested scene map:

```json
{
  "sceneId": "scene-02",
  "order": 2,
  "durationSeconds": 8,
  "narrationText": "The pointer moves to the middle of the sorted list.",
  "captionText": "Check the middle value.",
  "visual": {
    "type": "array_search",
    "title": "Find the target",
    "items": ["4", "9", "13", "21", "28"],
    "highlightIndexes": [2],
    "pointers": [
      { "index": 0, "label": "low" },
      { "index": 2, "label": "middle" },
      { "index": 4, "label": "high" }
    ]
  }
}
```

Scene schema version 1 is defined by `@sketchtalk/contracts/scenePolicy`; the shared parser normalizes and rejects untrusted visual objects. Supported visual types are `title_card`, `concept_map`, `process_flow`, `array_search`, and `story_scene`. Limits are: title 80 Unicode code points, subtitle 160, diagram label 48, up to 8 concept nodes and 10 links, 6 flow steps, 12 array items, 3 array pointers, and 2 story characters. Story environments, characters, emotions, actions, and props are enums rendered by built-in assets. IDs must be unique within a concept map; connections must reference existing nodes; array indexes must be unique and in range. Never store or execute model-generated HTML, JavaScript, CSS, raw SVG, shell strings, or arbitrary URLs. The plan API will separately validate scene count, narration/caption text, order, and total durations.

### 4.6 `projects/{projectId}/generations/{generationId}`

One requested output artifact and its durable pipeline status. A retry remains on the same generation if the approved plan/settings have not changed; a new user-requested generation gets a new ID.

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `ownerUid` | string | Yes | Must match parent user path. |
| `planId` | string | Yes | Approved plan used. |
| `planHash` | string | Yes | Must still match approved plan. |
| `status` | string enum | Yes | `queued`, `running`, `ready`, `failed`, `artifact_deleted`; canonical list and validation are in `packages/contracts/generationPolicy.js`. |
| `stage` | string enum | Yes | `queued`, `narrating`, `captioning`, `rendering`, `assembling`, `uploading`, `verifying`, `complete`. |
| `progressPercent` | number | Yes | Approximate UI hint from 0–100. |
| `attemptCount` | number | Yes | Integer from 0 to 3; shared `generationLimits.maxAttempts` is the current bound. |
| `workerStartedAt` | Timestamp/null | No | Last attempt start. |
| `artifact` | map/null | No | Internal storage key and verified media metadata; null until uploaded or deleted. Never return the object key in an API resource. |
| `artifactExpiresAt` | Timestamp/null | No | Set 30 days after upload; scheduled cleanup tombstones and removes expired media. |
| `artifactDeletedAt` | Timestamp/null | No | Set on user-requested artifact deletion or retention expiry. |
| `ttsProvider` | string | Yes | Provider identifier (`google`, `elevenlabs`, or `local-fake`). |
| `ttsModelOrVoiceId` | string/null | No | Selected non-secret model or voice identifier. |
| `ttsRateMicrosPerThousandCharacters` | integer | Yes | Configured estimate rate snapshot at reservation time. |
| `reservedCostMicrosUsd` | integer | Yes | Conservative TTS estimate reserved before enqueue. |
| `usageSummary` | map | Yes | Measured narration characters/duration and render duration; cost ledger is separate. |
| `error` | map/null | On failure | `{code, failedStage, retryable}` only; the API maps code to fixed safe message. |
| `demoMode` | boolean | Yes | Local fake output indicator; fake audio is silent and makes no provider call. |
| `outputProfile` | map | Yes | Current prototype output is MP4, 1280×720, 24fps; revise after Phase 5 measurement. |
| `usageMonth` | string | Yes | UTC `YYYY-MM` quota bucket for reservation settlement. |
| `workerLeaseId` | string/null | While processing | Random internal lease token; never returned by API. |
| `leaseUntil` | Timestamp/null | While processing | Allows recovery of a worker that stopped processing. |
| `terminalFailure` | boolean | Yes | Whether this generation has finished unsuccessfully. |
| `retryable` | boolean | Yes | Whether the same approved generation may be retried by policy. |
| `createdAt` | Timestamp | Yes | Server timestamp. |
| `updatedAt` | Timestamp | Yes | Server timestamp. |
| `completedAt` | Timestamp/null | No | Set when ready or terminally failed. |

Artifact sub-map before deletion:

```json
{
  "objectKey": "private/{uid}/{projectId}/{generationId}/video.mp4",
  "mimeType": "video/mp4",
  "byteSize": 5529662,
  "width": 1280,
  "height": 720,
  "durationSeconds": 60.0,
  "videoCodec": "h264",
  "audioCodec": "aac",
  "checksumSha256": "...",
  "captions": {
    "objectKey": "private/{uid}/{projectId}/{generationId}/captions.vtt",
    "mimeType": "text/vtt",
    "byteSize": 1024,
    "checksumSha256": "..."
  },
  "expiresAt": "Timestamp"
}
```

The public `GenerationResource` deliberately omits `objectKey`, signed URLs, provider diagnostics, and internal worker lease fields. It exposes only file name, MIME type, byte size, duration, dimensions, and SHA-256 checksum after verification. The strict runtime parser and TypeScript types live in `packages/contracts/generationPolicy.js` and `.d.ts`; keep the API response aligned with this shared contract.

The transactional outbox is `generationQueue/{generationId}` and contains only `projectId`, `generationId`, dispatch state/timestamps, `nextAttemptAt`, a bounded retry counter, and a safe dispatch error code. The task HTTP body contains only the two IDs. The API attempts immediate dispatch, and a scheduled server-side dispatcher drains pending rows with capped backoff and checks dispatched tasks for terminal state or expired worker leases; delivery does not depend on the owner polling. The task service independently validates the IDs and approved plan/hash. `generationLookup/{generationId}` maps an opaque generation ID back to its owner-scoped path for the worker and is server-only. Per-project request keys live at `generationIdempotency/{sha256(key)}`; raw keys are never stored. Each idempotency mapping stores `requestHash`, `generationId`, and `createdAt`; the hash covers plan ID, approved hash, and the fixed output profile. `generationMonthlyUsage/{yyyy-MM}` reserves count and estimated TTS cost at request time and settles once on ready or terminal failure; the current API cap is ten accepted attempts per user-month. `generationGlobalMonthlyUsage/{yyyy-MM}` enforces an operator-configured global estimated-cost ceiling. Provider mode fails closed unless provider, rate, per-user monthly cap, global monthly cap, and per-video ceiling are configured. Rates/caps are operator estimates, not provider quotes; the reservation snapshots the rate and conservatively commits reserved cost on uncertain/terminal failures.

On separate video deletion, set `artifact` to null and `status` to `artifact_deleted`, then create `generationMediaCleanupQueue/{generationId}` with the exact owner/project/generation prefix. A worker deletes the prefix and then removes the queue record. Keep the plan, usage ledger, and generation history unless the user deletes the entire project.

### 4.7 `projects/{projectId}/generationIdempotency/{keyHash}`

Maps an idempotency key to the first accepted generation. This makes duplicate submit behavior deterministic without querying a growing set of generation documents.

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `requestHash` | string | Yes | Hash of plan ID, plan hash, and fixed output profile. |
| `generationId` | string | Yes | ID of the original generation. |
| `createdAt` | Timestamp | Yes | Server timestamp. |

Creating the mapping and generation record must occur in one transaction. Reuse with the same request returns the existing generation; reuse with a different request is a conflict.

### 4.8 `projects/{projectId}/usageEvents/{usageEventId}`

Append-only, content-free usage ledger for billable provider calls and render work.

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `generationId` | string/null | No | Null for review/plan calls outside video generation. |
| `operation` | string enum | Yes | `brief_review`, `plan_generation`, `plan_repair`, `tts`, `render`, `storage`. |
| `stage` | string | No | Pipeline stage associated with the event. |
| `provider` | string | Yes | Provider identifier. |
| `modelOrVoiceId` | string | No | Model or voice identifier; never a secret. |
| `inputTokens` | number/null | No | LLM usage if returned by provider. |
| `outputTokens` | number/null | No | LLM usage if returned. |
| `characters` | number/null | No | TTS characters processed. |
| `computeMillis` | number/null | No | Render worker time. |
| `estimatedCostUsd` | number/null | Yes | TTS estimate at the reserved rate; null where no cost rate is configured. |
| `actualCostUsd` | number/null | No | Populate when provider reports exact cost. |
| `currency` | string | Yes | `USD` for current estimates. |
| `billingRisk` | string | Yes | `none`, `estimated`, or `possible`. |
| `outcome` | string enum | Yes | `completed` or `failed`. |
| `createdAt` | Timestamp | Yes | Server timestamp. |

Never store raw prompts, user text, audio, provider response bodies, credentials, or signed URLs in usage events. Retention can be longer than video artifact retention if needed for product accounting, but should have a defined policy.

### 4.9 `users/{uid}/generationMonthlyUsage/{yyyy-MM}`

Small counter/reservation record used for fast user quota enforcement. The ledger remains the audit source; this document is an atomic operational projection.

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `month` | string | Yes | UTC calendar month, e.g. `2026-11`. |
| `reservedCount` | number | Yes | Incremented transactionally before enqueue. |
| `completedCount` | number | Yes | Settled on successful completion. |
| `failedCount` | number | Yes | Settled on terminal failure. |
| `reservedCostMicrosUsd` | integer | Yes | Reserved estimated TTS cost for active generations. |
| `committedEstimatedCostMicrosUsd` | integer | Yes | Settled estimated cost for completed/failed generations. |
| `updatedAt` | Timestamp | Yes | Server timestamp. |

Update quota reservation and generation creation atomically. Release or settle the reservation on terminal state. Do not rely on client-side counters.

### 4.10 `generationGlobalMonthlyUsage/{yyyy-MM}`

Global atomic projection used to stop provider-mode TTS reservations at the configured application-wide monthly estimated-cost ceiling. Fields mirror the user monthly cost fields: `month`, `reservedCostMicrosUsd`, `committedEstimatedCostMicrosUsd`, and `updatedAt`. Values are integer USD micros. It contains no user content or provider credentials.

### 4.11 `generationMediaCleanupQueue/{generationId}`

Server-only durable work record for user-requested artifact deletion or 30-day media expiry. It stores `ownerUid`, `projectId`, `generationId`, exact `prefix`, `status` (`pending`/`processing`), `attemptCount`, `nextAttemptAt`, nullable `leaseUntil`, timestamps, and safe `lastErrorCode`. The worker validates the prefix against the three IDs before deletion and removes the queue record after success.

### 4.12 `accountDeletionJobs/{uid}`

Server-only account deletion schedule keyed by UID. It stores `uid`, `status` (`scheduled`/`processing`), `requestedAt`, `purgeAfter`, `nextAttemptAt`, bounded retry metadata, nullable lease, and timestamps. The worker deletes this record after successfully deleting the Firebase Auth account so the UID is not retained in a completed job.

### 4.13 `productEvents/{eventId}`

Append-only, server-generated MVP funnel events. Store only the allowlisted event (`project_created`, `review_completed`, `plan_approved`, `video_generated`, `video_downloaded`, `video_feedback_submitted`), `ownerUid`, `projectId`, optional `generationId`, small numeric/boolean/enum `properties`, `createdAt`, and 90-day `expiresAt`. Never store description/script text, names/emails, provider responses, signed URLs, or free-form comments. Account deletion removes events by owner; project deletion removes events by owner/project; Firestore TTL is a secondary retention backstop.

### 4.14 `productFeedback/{generationId}`

One owner-editable rating per generated video, containing `ownerUid`, `projectId`, `generationId`, integer `rating` (1–5), allowlisted `category` (`overall`, `narration`, `visuals`, `captions`, `technical`), `createdAt`, `updatedAt`, and 90-day `expiresAt`. Free-text feedback is deliberately not collected in the initial beta. The collection is API-only and deleted during account/project cleanup.

### 4.15 `users/{uid}/reviewDailyUsage/{yyyy-MM-dd}`

Atomic per-user ceiling for live Gemini reviews. `count` tracks successful calls and reserved in-flight slots against the 20-per-UTC-day success cap. `attempts` separately bounds provider retries to 60 per UTC day. Provider failures release the in-flight slot; cache hits and local mock reviews do not use quota. These documents contain only counters and the server update timestamp and should expire after the operational retention window is selected.

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `count` | number | Yes | Successful live review calls counted against the daily quota. |
| `inFlight` | number | Yes | Calls currently reserved and not yet completed. |
| `attempts` | number | Yes | Total provider attempts, including failures; hard-capped at 60 per UTC day. |
| `updatedAt` | Timestamp | Yes | Server timestamp. |

## 5. State and consistency rules

### Brief and review

- A saved brief/settings change creates a new immutable `briefVersions` document and increments the project revision.
- A review always references the exact brief version ID. A review of an old version cannot satisfy the current project's review step.
- Any brief change clears the project's `latestReviewId`, `approvedPlanId`, and `currentGenerationId` pointer as applicable.

### Plan and approval

- Model-generated plans and user-edited plans are separate immutable plan documents.
- Approval is bound to a plan ID and `contentHash`.
- Editing a plan creates a new plan and requires a new explicit approval.
- A generation can only refer to a plan whose status is approved and whose content hash still matches.

### Generation and artifact

- Parent project `workflowStage` is a dashboard projection; generation document is the source of truth for progress and errors.
- Each transition updates generation state and project summary consistently, preferably in one Firestore transaction.
- Mark `ready` only after an uploaded artifact passes file checks and metadata is saved.
- A separate artifact deletion removes media while preserving project, briefs, reviews, plans, and generation history.

## 6. Access control and security rules

### Client access pattern

Proposed MVP pattern: the browser reads/writes application data only through the backend API. The API verifies Firebase ID tokens, derives the UID from the verified token, and performs owner checks before Firestore Admin SDK operations. This makes quota/cost enforcement and state transitions consistent.

If this pattern is used, Firestore client rules should deny all direct project document reads/writes. The only current direct-client exception is the minimal `users/{uid}` profile document, protected by the field allowlist in [`firestore.rules`](./firestore.rules). The Admin SDK bypasses Firestore Security Rules, so server-side ownership checks are mandatory for every API operation. Do not rely on a hidden project ID as authorization.

If direct browser reads (for example, live generation updates) are later added, add separate strict rules scoped to the relevant resource and make writable fields narrowly allowlisted. Do not allow the client to modify `workflowStage`, `ownerUid`, approval metadata, generation status, usage, costs, or artifact keys.

### Storage

- Keep video and temporary audio objects private.
- Generate short-lived signed URLs only after verifying that the authenticated user owns the generation.
- Use object keys with UID/project/generation IDs, but do not treat an unguessable key as access control.
- Temporary render assets should expire quickly; final videos should follow the retention policy.

## 7. Indexes and query patterns

Expected MVP queries:

| Query | Expected index |
| --- | --- |
| List a user's non-deleted projects ordered by `updatedAt` descending | Composite: `isDeleted ASC`, `updatedAt DESC` under that user's `projects` subcollection |
| Load a project's latest review | Direct document via `latestReviewId`; no collection scan |
| List plan versions by `version` descending | `plans` subcollection, `version DESC` |
| List generation history by `createdAt` descending | `generations` subcollection, `createdAt DESC` |
| List usage events for a project/month | `usageEvents`, `createdAt DESC` plus optional `operation` filter; add composite only when the product needs that query |
| Read quota | Direct document `monthlyUsage/{yyyyMM}` |

Use cursor pagination for project/history lists; avoid unbounded reads and offsets. Do not add speculative indexes until queries are implemented. Keep the generated Firestore index manifest in source control.

## 8. Limits and validation

Implemented MVP brief limits and settings:

- Brief description: 1–10,000 Unicode code points after trimming.
- Project title: 1–120 Unicode code points after trimming; control characters are rejected.
- Target duration: exactly 30, 60, or 90 seconds.
- Language: English (`en`).
- Voices: Indian English (`en-IN-Neural2-A`) and US English (`en-US-Neural2-A`); default Indian English. Voice availability remains provisional until TTS feasibility is completed.
- Visual style: animated diagrams (`diagram-v1`); this is the only MVP style.
- New project form default duration: 60 seconds; the API still requires the client to submit a supported duration.
- Shared constants, user-facing option labels, default settings, and trimmed Unicode code-point counting live in [`packages/contracts/briefPolicy.js`](./packages/contracts/briefPolicy.js).
- Plan: maximum 12 scenes; maximum per-scene narration/caption lengths enforced.
- Audio/video: store object references only; no base64 media in Firestore.
- Document size: keep each plan/review/generation document well below Firestore's 1 MiB document limit.
- Arrays: cap findings, scenes, nodes, edges, and labels to avoid large/expensive writes.
- Enums: validate `workflowStage`, `status`, `language`, `voiceId`, `visualStyleId`, scene types, and renderer schema version against server allowlists.
- Timestamps and owner IDs: set on the server; ignore or reject client-supplied ownership/timestamps.

These values should be configured centrally so changing a limit does not require a schema migration.

## 9. Deletion, retention, and migrations

### Delete video only

- Hide the artifact immediately after owner authorization and enqueue private-prefix cleanup.
- Retain project, brief, review, plan, usage, and generation metadata. Failed storage deletion is retried; the cleanup queue record is removed after success.

### Delete project

- Mark project `isDeleted = true` and exclude it from the dashboard immediately.
- The API hides the project immediately and schedules a 30-day recovery window. The cleanup worker deletes private media, project data, and related top-level generation dispatch/lookup/cleanup records. Firestore does not automatically delete nested subcollections.

### Delete account

- Account deletion sets `accountState = deletion_requested`, blocks normal API access, and schedules a 30-day recovery window. The owner may cancel during the window. At expiry the worker removes private media and top-level dispatch records, recursively deletes user Firestore data, then deletes the Firebase Auth identity. Failures retry and retain the scheduled job.

### Retention proposal

- Final-video retention: 30 days after generation, with user-initiated earlier deletion. An hourly worker tombstones expired artifacts before deleting their storage prefixes.
- Temporary files: removed in the worker `finally` path; configure daily host-level stale-temp cleanup as a crash-recovery backstop.
- Usage records: retain only as long as necessary for cost reporting and abuse controls; set a separate period from media retention.
- Apply storage lifecycle policies and a scheduled orphan cleanup process; do not depend solely on application code executing perfectly.

### Schema evolution

- Include `schemaVersion` on root user/project documents and `sceneSchemaVersion` on each plan.
- Add optional fields with defaults first; avoid renaming/removing fields in-place while old app versions or queued jobs may still read them.
- Use background migration scripts for large changes and make them resumable/idempotent.
- Keep renderer support for prior scene schema versions until all queued generations using them finish or expire.
- Treat Firestore location as an initial infrastructure decision; select it before creating production data.

## 10. Open database decisions

1. Approve Firestore and the `users/{uid}/projects/{projectId}` hierarchy.
2. Confirm whether brief revisions should be retained indefinitely, or only while referenced by plans/generations.
3. Adopt 30-day artifact retention and a 30-day project/account deletion recovery window; validate these against legal/privacy requirements before public launch.
4. Set input/scene limits and beta monthly generation/cost quotas.
5. Confirm whether all data reads/writes go through the API, or whether the browser may subscribe directly to generation documents for progress.
6. Confirm video object storage (R2 versus Google Cloud Storage) before writing storage-specific implementation details.

## 11. Implementation notes for the next API design phase

The API contract should map cleanly onto this model:

- Project creation/update writes a brief version and updates the current pointer transactionally.
- Review and plan creation return resource IDs and statuses tied to explicit version IDs.
- Plan editing creates a version; approval binds to the exact hash.
- Generation creation reserves quota, creates an idempotency mapping and generation record, then enqueues a task.
- Progress reads expose a safe projection of generation state without exposing object keys or provider diagnostics.
- Download URL creation performs an ownership check and returns a short-lived signed URL.
- Video deletion changes artifact state without deleting the project plan.

Request and response schemas, HTTP status codes, and examples are intentionally deferred to the separate API contracts document.

## 12. References

- [Firestore data model](https://firebase.google.com/docs/firestore/data-model)
- [Firestore Security Rules](https://firebase.google.com/docs/firestore/security/get-started)
- [Firebase Admin ID-token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens)
- [Firestore quotas and limits](https://firebase.google.com/docs/firestore/quotas)
- [Firestore pricing and free quota](https://firebase.google.com/docs/firestore/pricing)
- [Cloud Tasks retry configuration](https://docs.cloud.google.com/tasks/docs/configure-retry-task)
- [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/)
