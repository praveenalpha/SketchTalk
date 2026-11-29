# SketchTalk — Implementation Plan

**Status:** Phases 0–7 implementation is present. Phase 8 repository preparation is implemented; staging deployment, private beta, and public release review still require live cloud setup and operator sign-off.

### Product pivot addendum — Idea Studio

The existing “Make the idea clearer” area now includes a conversational Idea Studio for brainstorming, with optional browser speech input. Chat is session-only in the browser. Selecting a suggestion explicitly saves it as a new brief version, creates a script/scene draft, and moves the creator to that draft for review; approval before video generation remains a separate action.

- [x] Add an owner-authenticated API route with bounded message validation and a separate Gemini provider switch.
- [x] Keep the Gemini key server-side, leave review/planning provider settings untouched, and cap live Idea Studio attempts at 20 per user per UTC day.
- [x] Add in-memory chat UI, idea cards, “Use this idea” handoff, and browser speech recognition with typed fallback.
- [x] Update the “Use this idea” action to save a new brief version, create its script/scene draft through the configured plan provider, and scroll to “Shape the story before it moves.”
- [x] Document the provider data flow and do not persist or log chat text.
- [ ] Validate the API key and make one live Gemini request after network access is available; verify the rendered browser interaction and microphone permissions.

**Local configuration:** `.env.api.local` contains the server key and opts only `IDEA_ASSISTANT_PROVIDER=gemini` with `IDEA_ASSISTANT_MODEL=gemini-3.5-flash-lite`. The key is server-side and must not be committed. Free-tier Google terms may permit submitted content to improve Google products; the UI and privacy notice disclose this and advise against sensitive content.
**Plan style:** Small numbered steps; an explicitly requested phase batch may implement its full step range together
**Source of truth:** PRD, architecture, database design, and API contracts linked from [README](./README.md)

## How we will work

1. Work one numbered step at a time unless you explicitly ask for a full phase batch.
2. Agree on behavior and acceptance checks; record open decisions instead of silently guessing.
3. Keep code, API contracts, database design, and handoff documentation in sync.
4. Mark a step complete only after implementation QA and your review.
5. Video rendering and TTS remain separate from plan-provider work and require the later feasibility decisions.

Each step is intended to be small enough to understand and review in one sitting. The checkboxes track implementation progress, not tests. No product feature is marked complete by the scaffold alone.

## Current position

- [x] **Step 0 — Create the repository scaffold.** Set up the web, API, worker, shared-contracts, and Firebase-rule boundaries, plus starter commands and this roadmap.
- [x] **Step 1 — Prepare the local development environment.** Node.js/npm are installed, dependencies are locked, and the web/API shells have been exercised.

**Current focus:** Phase 8 repo preparation is in place. Provision isolated staging projects and domains, deploy and verify, run the private beta, then complete the release gates. Phase 5 voice/renderer evidence and Phase 4, 6, and 7 runtime/browser QA remain open. The worker supports an explicitly gated TTS provider path; local fake mode uses silent placeholder audio and makes no provider calls. Do not enable paid provider mode for public traffic until the feasibility evidence and budget are reviewed.

## MVP feature map

| Area | User outcome | Plan steps |
| --- | --- | --- |
| Public website | Understand SketchTalk and start creating | 2–3 |
| Account | Sign in with Google, onboard, sign out safely | 4–7 |
| Projects | Create, find, rename, reopen, and delete private projects | 8–12 |
| Brief | Write a description and choose duration/voice | 13–17 |
| AI review | See advisory clarity, completeness, and possible-accuracy suggestions | 18–22 |
| Script and scenes | Draft, edit, reorder, and approve a narration/scene plan | 23–29 |
| Video pipeline | Generate narration, captions, animation, and an MP4 asynchronously | 30–42 |
| Video library | Track progress, preview, download, retry, and delete the video artifact | 43–49 |
| Safety and launch | Quotas, privacy cleanup, monitoring, deployment, and beta readiness | 50–56 |

## Ordered implementation steps

### Phase 0 — Workspace and UI foundation

- [x] **0.1 Repository scaffold.** Create the web/API/worker/contracts workspaces and minimal entry files.
- [x] **0.2 Project map and roadmap.** Link the existing product documents and record the incremental implementation order.
- [x] **1.1 Local runtime.** Node.js 26.13.1 and npm 11.20.0 are available; workspace typecheck/build passed in QA.
- [x] **1.2 Install workspace dependencies.** Workspace lockfile is committed.
- [x] **1.3 Start the web app.** The Vite React app and public site are implemented and rendered in QA.
- [x] **1.4 Start the API shell.** The API exposes `GET /healthz`; product routes remain a later step.
- [x] **2.1 Add design tokens.** The reviewed Stitch palette and type styles are in the web styles.
- [x] **2.2 Add shared app primitives.** The home/auth shell has reusable brand and control components with focus styles.
- [x] **2.3 Add route skeleton.** Public, sign-in, privacy, and protected dashboard routes are implemented.

### Phase 1 — Public site and account access

- [x] **3.1 Build the public home hero.** Add the SketchTalk headline, illustration area, short value proposition, and primary/secondary actions.
- [x] **3.2 Build the “how it works” section.** Explain Describe → Review → Generate in three concise steps.
- [x] **3.3 Build sample-video and audience sections.** Show story, coding, and science examples; keep links clearly marked as samples until actual videos are connected.
- [x] **3.4 Finish public navigation and footer.** Add sign-in, privacy page, and responsive behavior.
- [x] **4.1 Configure Firebase web app for local development.** Add environment validation and document the Firebase project setup without committing credentials.
- [x] **4.2 Implement Google sign-in.** Add the Google provider flow and understandable loading/error/cancel states.
- [x] **4.3 Implement sign-out.** Add a dashboard sign-out action with loading and error states.
- [x] **4.4 Protect signed-in routes.** Send signed-out visitors away from `/dashboard` and route authenticated users into the dashboard after profile setup.
- [x] **5.1 Add first-run creator profile choice.** Save educator/developer/storyteller/other preference and allow skipping or changing it later.

**Step 5.1 behavior and acceptance:** Show the four optional choices on the dashboard when no preference is saved. Saving persists only `creatorType` and `updatedAt` to the signed-in owner's profile; refresh restores the choice. A saved choice can be changed. “Skip for now” leaves the preference unset and provides a way to choose later. Show a clear retryable error if Firestore rejects the save. The published owner-only rule accepts only the four listed values and continues rejecting extra profile fields.

### Phase 2 — API, data, and projects

- [x] **6.1 Select the API framework.** Compared Node's HTTP server, Express, and Fastify; selected Fastify and recorded ADR-011 before adding dependencies.
- [x] **6.2 Configure Firebase Admin and token verification.** Verify Firebase ID tokens at the API boundary; add safe error responses and request IDs.

**Step 6.2 behavior and acceptance:** `GET /healthz` and `GET /v1/healthz` remain public. Every other `/v1/*` request requires `Authorization: Bearer <Firebase ID token>`; the API derives the UID only from the verified token. Missing/invalid credentials return a stable `401 application/problem+json`; missing Admin configuration or provider availability returns a safe `503`. All responses include a server-generated request ID, and tokens/provider messages are excluded from responses and logs. Local credentials and emulator settings are documented without committing secrets.

**QA follow-up (November 28, 2026):** Fixed the public-route check so only `GET /v1/healthz` is exempt, and narrowed `unknown` before reading a framework error's `statusCode`. `npm run typecheck` and `npm run build` pass. Fastify injection verified `GET /healthz` → 200, `GET /v1/healthz` → 200, `POST /v1/healthz` without a token → 401, and an unimplemented `/v1/*` request without a token → 401; each returned a server-generated request ID. Later emulator runtime check (November 29): an emulator-issued token was accepted by the protected hook, a missing token returned 401, and the decoded UID reached an in-process protected handler and matched the Auth Emulator user. Actual browser-driven Google sign-in remains untested. The app build reports an existing Vite warning for a client chunk above 500 kB.
- [x] **6.3 Connect Firestore in local development.** Configure emulator/project selection and keep production credentials out of local files.

**Step 6.3 behavior and acceptance:** Start Auth and Firestore emulators with one demo project ID and local-only ports (Auth 9099, Firestore 8080, API 8081). The web SDK connects only when `VITE_USE_FIREBASE_EMULATORS=true`; the API Admin SDK reads Auth/Firestore emulator host variables and can initialize without ADC in emulator mode. Local environment templates are safe to commit, actual local files remain ignored, and the emulator rules preserve owner-only profile access while denying direct browser access to project/workflow documents. Runtime check (November 29): Auth/Firestore emulator services and Emulator UI were reachable; Auth emulator issued a test identity/token; Firestore REST accepted profile creation with server timestamps and the owner token, then returned the profile on owner read (200/200); API and web health/page endpoints returned 200. The API and Firestore initially shared port 8080; local API was moved to 8081. Actual browser-driven Google sign-in and the web SDK's `ensureUserProfile` path remain to be checked.
- [x] **6.4 Add API authorization helpers.** Derive the user UID from the verified token and centralize owner checks.

**Steps 6.2–6.3 review status:** Accepted after the November 29 QA follow-up and local emulator verification. Browser-driven Google sign-in remains an additional UI check, separate from the completed API token, UID propagation, emulator configuration, and Firestore owner-rule checks.

**Step 6.4 behavior and acceptance:** API handlers use `requireAuthenticatedUser(request)` for the verified user; use `requireResourceOwner(request, ownerUid)` after loading an owner-scoped resource. Missing authentication returns generic 401. Missing, malformed, or mismatched owner IDs return the same generic 404, avoiding resource-existence disclosure. The helper returns the authenticated user to support subsequent path construction. No project endpoint is introduced by this step.
- [x] **7.1 Define shared project types.** Add resource types from the API contract without exposing Firestore document shapes to the browser.

**Step 7.1 behavior and acceptance:** Keep compile-time TypeScript types in the shared contracts package for supported duration and workflow stage values, project brief/resource/list views, and the create-project request. API response types use ISO timestamp strings and opaque IDs, and omit Firestore-only fields including owner UID and schema metadata. These types do not replace runtime request validation, which is implemented with the corresponding endpoint.
- [x] **7.2 Create a project.** Implement one authenticated create-project endpoint and its persistence path.

**Step 7.2 behavior and acceptance:** `POST /v1/projects` requires the verified Firebase user, validates a trimmed description (1–10,000 Unicode code points), required duration (30/60/90), optional bounded/control-free title, and allowlisted language/voice/visual settings. Defaults are English, Indian-English Neural2-A, and `diagram-v1`. It generates an opaque project ID and brief-version ID, writes the owner-scoped project plus revision-1 brief atomically, and returns the API `ProjectResource` view without Firestore-only fields. Missing auth returns 401; invalid request returns 422; unsupported settings return 422; Firestore failure returns a safe 503. No list/read/update/delete endpoint is added in this step.
- [x] **7.3 List the current user’s projects.** Return only owner-scoped summaries with stable status and timestamps.

**Step 7.3 behavior and acceptance:** `GET /v1/projects` requires the verified user and queries only `users/{uid}/projects` where `isDeleted == false`. Results order by `updatedAt` descending, then document ID ascending. `limit` defaults to 20 and is bounded to 1–50. An opaque cursor contains the exact last-seen timestamp and project ID; each page reads one extra result to determine `nextCursor`. Malformed/repeated parameters return 422; data access failures return a safe 503. A composite index for soft-delete filtering and stable ordering is included. No other project endpoints are added.

**Step 7.3 QA sign-off (November 29, 2026):** Pass. QA verified authentication, owner-only/non-deleted results, summary-only fields, page sizes 20/50, 51-record cursor pagination with no duplicates/gaps, stable ID tie-breaking for equal timestamps, terminal `nextCursor: null`, and 422 errors for invalid/repeated pagination values and malformed cursors. Typecheck, build, `git diff --check`, and Firestore index JSON parsing passed. Emulator test data was removed. The web bundle warning above 500 KB remains. Deploy the composite index before production use.
- [x] **7.4 Load one project.** Add owner-checked project detail retrieval and not-found behavior.

**Step 7.4 behavior and acceptance:** `GET /v1/projects/{projectId}` loads only beneath the verified user's path, confirms the stored owner UID, and loads the exact brief version referenced by the project. It returns the `ProjectResource` API view only, excluding Firestore-only fields. Missing, deleted, and non-owned projects return the same 404. Invalid stored pointers/records return a safe internal error; Firestore read failures return a safe 503. No project mutation is added by this step.

**Step 7.4 QA sign-off (November 29, 2026):** Pass. QA verified owner 200, current brief pointer, API-safe fields and ISO timestamps, generic 404 for missing/deleted/foreign/other-user-path projects, 401 without auth, 404 for malformed IDs, and safe 500 for a missing referenced brief. Typecheck/build/diff checks passed; emulator records were removed. The web bundle warning above 500 KB remains.
- [x] **7.5 Rename a project.** Add title update with bounds and save feedback.

**Step 7.5 behavior and acceptance:** `PATCH /v1/projects/{projectId}` accepts only a `title`, trims it, and enforces 1–120 Unicode code points with no control characters. It updates only the owner-scoped project title and `updatedAt` in a Firestore transaction; it does not mutate or append a brief version. Success returns `{id,title,updatedAt}`. Missing, deleted, and non-owned projects return the same generic 404; invalid bodies/titles return 422; database failures return a safe 503.

- [x] **7.6 Soft-delete a project.** Hide it from normal lists and inaccessible project routes; defer media cleanup.

**Step 7.6 behavior and acceptance:** `DELETE /v1/projects/{projectId}` requires authentication and owner scope, then atomically sets `isDeleted: true`, `deletedAt`, `updatedAt`, and `workflowStage: "deleted"`. Success returns 200 with the project ID, deleted stage, and timestamp. Missing/deleted/non-owned projects return the same generic 404; Firestore failures return a safe 503. Existing list filtering excludes the project, while detail and rename reject it. The endpoint does not delete child records or media objects.

**Steps 7.5–7.6 QA sign-off (November 29, 2026):** Pass. Typecheck and build passed. Emulator checks verified title trimming and the 120-code-point boundary; rejection of missing, empty, oversized, control-character, and extra-field rename inputs; unchanged brief history and unrelated fields; generic 404 for missing/foreign resources; atomic soft-delete metadata; repeated-delete 404; list exclusion and detail/rename rejection; and retained child brief records. A child-retention assertion was rerun with a seeded child fixture and passed. Emulator accounts and records were removed. The web bundle size warning above 500 KB remains.
- [x] **8.1 Build the dashboard empty state.** Help a new user understand that project creation is the next capability.
- [ ] **8.2 Connect project list to the dashboard.** Show real project title, status, and last-updated time.

**Step 8.2 behavior and acceptance:** Fetch `GET /v1/projects` with the signed-in user's Firebase ID token. Render project title, workflow status, and last-updated date; use the existing empty state only when the API returns no projects. Include loading, retryable error, and cursor-based load-more states. Deleted projects remain hidden by the API. Project opening and management actions remain Step 8.3.

**Step 8.2 QA report (November 29, 2026):** Partial pass. `npm run typecheck`, `npm run build`, and `git diff --check` passed. API client checks verified Firebase bearer token, page size 50, cursor preservation, rejection of malformed/deleted summaries, and recovery guidance for 401/network failures. Loading, populated, empty, retry, and load-more UI states were present in code but not browser-verified because browser control was disabled in Work settings and browser automation was unavailable. Bundle warning above 500 KB remains. No emulator data was created. Browser UI verification remains open.
- [ ] **8.3 Add create/open/rename/delete dashboard actions.** Wire each control to the project API and show success/error states.

**Step 8.3 behavior and acceptance:** Provide a minimal create form (description and 30/60/90-second duration, with optional title) using `POST /v1/projects`; open an authenticated project detail view using `GET /v1/projects/{projectId}`; rename inline using `PATCH /v1/projects/{projectId}`; and require an explicit confirmation before soft-deleting through `DELETE /v1/projects/{projectId}`. Match the API's trimmed Unicode code-point limits in the UI (title 120, description 10,000). Update the dashboard after successful actions and show actionable errors without exposing provider details. Full brief editing/review remains in Phase 3.

**Step 8.3 QA report (November 29, 2026):** API and client-helper checks passed: typecheck/build, local-emulator create → open → rename → reopen → delete flow, list exclusion and 404 after delete, configured-origin CORS preflight and rejection of an unconfigured origin, and authenticated POST/GET/PATCH/DELETE client requests. The follow-up code-point fix passed title 120/121 and description 10,000/10,001 boundaries, including emoji; typecheck/build/diff checks passed. Browser interaction and visual checks remain open because local browser use is disabled in Work settings. The >500 KB web bundle warning remains.

### Phase 3 — Brief and advisory review

- [ ] **9.1 Define brief limits and settings allowlists.** Set description length, supported durations, English voice IDs, and default visual style.

**Step 9.1 behavior and acceptance:** Maintain one shared policy module at `packages/contracts/briefPolicy.js` with matching TypeScript declarations. It defines title 1–120 and description 1–10,000 trimmed Unicode code-point bounds, suggested-title limits (10 words/80 code points), durations (30/60/90), language (`en`), voices (`en-IN-Neural2-A`, `en-US-Neural2-A`), visual style (`diagram-v1`), option labels, and defaults (60 seconds in the form; `en`, Indian-English voice, and `diagram-v1` in the API). The API validates and reads records against these allowlists; the UI uses the same options/limits/counting helper; contracts use the derived literal types. The create API continues to require a duration. Voice availability remains provisional pending TTS feasibility.

**Step 9.1 QA report (November 29, 2026):** Policy boundary and API checks passed. QA identified a duplicate duration allowlist in the dashboard API client; that validation now uses the shared duration tuple. The client/typecheck/build rerun remains pending. Browser QA for Steps 8.2–8.3 remains open; web bundle warning above 500 KB remains.

**Step 9.1 implementation status:** Shared runtime policy, TypeScript declarations, web/API consumption, and product/API/database documentation are implemented. The client duration duplication is fixed; a QA rerun is pending.
- [ ] **9.2 Build the description form.** Add title, text input, duration choices, and voice selection using the approved Stitch flow.

**Step 9.2 behavior and acceptance:** The dashboard's new-project form collects an optional title, required description, required target duration from the shared 30/60/90-second choices, and narration voice from the shared Indian-English/US-English options. Default duration is 60 seconds and default voice is Indian English. Submit all selected fields to `POST /v1/projects`; display server validation/network errors and keep the user's form values on failure. The API creates the first brief version; editing/saving later versions remains Step 9.3.

**Step 9.2 QA report (November 29, 2026):** Pass. Typecheck/build and local API/emulator checks passed for both voice choices, Indian-English defaulting, and rejection of unsupported voices. Temporary QA data was removed. Dashboard browser QA and Steps 8.2–8.3 browser QA remain open; the bundle-size warning remains.

**Step 9.2 implementation status:** Form and shared duration-client validation are implemented and QA signed off.
- [x] **9.3 Save immutable brief versions.** Save only on explicit save or stage transition; do not create a database version per keystroke.

**Step 9.3 QA sign-off (November 29, 2026):** Pass for API and build checks. Typecheck/build passed; emulator checks verified revision 2 creation and pointer advancement, revision 1 immutability, current brief visibility through detail, reset to draft with stale pointers cleared, 10,000-code-point acceptance, invalid-body rejection, and missing-project 404. Temporary emulator data was removed. Browser interaction remains unverified because local browser use is disabled; bundle warning is about 802 kB.

**Step 9.3 behavior and implementation:** The project detail page allows explicit edits to description, duration, and narration voice. `PUT /v1/projects/{projectId}/brief` validates the complete brief/settings replacement and, in one Firestore transaction, appends an immutable revision and moves the current pointer. The project returns to draft and clears stale review, plan, approval, and current-generation pointers. Earlier snapshots remain intact. QA signed off API/build behavior; browser verification is pending.
- [x] **9.4 Restore saved drafts.** Reopen a project with its current brief and settings after navigation/refresh.

**Step 9.4 behavior and implementation:** Opening a project fetches its `ProjectResource` from the authenticated detail endpoint, which resolves the current brief pointer. The detail page displays the saved description and settings, and opening Edit Brief seeds the form from that same current version. The visible revision number confirms which saved version was restored. Changing project IDs resets stale page state before loading the next resource. No unsaved keystrokes are persisted; only explicit saves create versions.

**Step 9.4 QA status:** Implementation is present and the detail API's current-pointer behavior was verified in Step 9.3 QA. Browser navigation/refresh interaction remains open due browser controls being unavailable.
- [x] **10.1 Define review result schema.** Validate categories, severity, messages, and user disposition; label findings as advisory.

**Step 10.1 behavior and implementation:** Added shared review categories, severity/disposition/status enums, bounded text/count policy, TypeScript resource/output types, and runtime parsers for untrusted reviewer output and persisted findings in `@sketchtalk/contracts/reviewPolicy`. Unknown fields, unsupported enum values, blank/oversized messages, and more than 12 findings are rejected. Model output contains only summary and finding content; the server assigns stable IDs and starts user disposition at `pending`. Review content is advisory and cannot be represented as a verified fact-check.

**Step 10.1 QA sign-off (November 29, 2026):** Pass. Typecheck/build and runtime boundary checks passed for all enum combinations, dispositions, trim/Unicode boundaries, optional suggestions, 12-finding maximum, and 14 invalid cases. All allowlists/limits are frozen. The bundle warning is about 802 kB.
- [x] **10.2 Add a local mock reviewer.** Produce deterministic review responses for manual UI development without paid provider calls.

**Step 10.2 behavior and implementation:** Added a `BriefReviewer` interface and `LocalMockBriefReviewer` implementation under `apps/api/src/reviews`. It deterministically checks for audience context, concrete examples in instructional descriptions, and absolute wording that may need qualification. Every result passes through the shared Step 10.1 parser. The mock makes no network/provider calls, invents no verified fact-checks, and assigns no IDs/dispositions; those are review orchestration responsibilities. It is available through Step 10.3's provider selection.

**Step 10.2 QA status:** Implementation is complete; repeatability, rule triggers, schema compatibility, and workspace typecheck/build remain to be verified.
- [x] **10.3 Add review API operation.** Tie the review to the exact brief version and return cached results unless a fresh review is requested.
- [x] **10.4 Render review suggestions.** Separate user text from suggestions; provide accept/dismiss and uncertainty copy.
- [x] **10.5 Edit and rerun review.** Create a new brief version and ensure old findings cannot appear as current.
- [x] **10.6 Choose and connect the AI provider.** Confirm model, data terms, output limits, price controls, and server-side secret setup before live calls.

**Steps 10.3–10.6 behavior and implementation:** The authenticated API creates, caches, loads, and updates dispositions for owner-scoped reviews tied to exact brief version IDs. Cache hits are reused unless `force` is true. A review that finishes after the brief changes is retained as history but does not become current. The project page restores only the review matching the current brief version, renders advisory findings separately from user text, and supports accepting/dismissing each suggestion. Saving a brief clears the review UI and stale workflow pointer; “Review again” explicitly requests a fresh result.

The local mock is the default provider. Live mode uses Gemini 2.5 Flash-Lite, requests schema-constrained JSON, sends only description and duration, limits output to 1,000 tokens, disables grounding, caches results by brief version, and caps uncached live attempts at 20 per user per UTC day. A content-free usage event records token counts and estimated cost. Live mode additionally requires `BRIEF_REVIEW_PROVIDER=gemini`, a server-side `GEMINI_API_KEY`, and `GEMINI_PAID_SERVICE_CONFIRMED=true`; it remains disabled until an operator configures these values in the ignored local environment or hosting secret manager. The configured Google Cloud project must have active billing.

**Steps 10.3–10.6 QA status:** Implementation is complete; combined API/emulator, UI, concurrency/staleness, provider-schema, and build QA is pending. No live Gemini request was sent during implementation.

### Phase 4 — Script, scene plan, and approval

- [ ] **11.1 Define the versioned scene schema.** Choose the first small allowlist of declarative animated-diagram scene types.

**Step 11.1 behavior and implementation:** Added version 1 of the renderer-independent scene visual schema in `packages/contracts/scenePolicy.js` with TypeScript declarations. It supports `title_card`, `concept_map`, `process_flow`, and `array_search`, with strict unknown-field rejection, normalized bounded text, node/link/index validation, and frozen allowlists/limits. The schema accepts only structured primitive data; it does not accept executable markup, raw SVG, code, or arbitrary URLs. API and database docs publish the supported fields and limits.

**Steps 11.1–11.9 behavior and implementation:** Plan policy validates normalized script text, up to 12 ordered scenes, scene IDs, bounded narration/captions, safe visual payloads, and total duration against the selected 30/60/90-second target. Narration duration is estimated at 130 words per minute. A deterministic local mock supplies story, binary-search, and generic explainer drafts. The authenticated API creates/caches drafts, loads current or historical plans, saves optimistic-concurrency-checked revisions with new IDs/hashes, and approves only the current saved plan hash. The project page restores the current plan, edits script and scene fields, reorders scenes using keyboard-accessible controls, reports duration estimates, saves new versions, and requires separate explicit approval. Gemini planning is gated independently from Gemini review by `PLAN_GENERATION_PROVIDER`, the server key, and separate paid-service acknowledgement; it is limited to five successful calls and 20 attempts per user/day, has a 4,000-token output cap, no search grounding, strict schema parsing, and content-free cost usage events. No live provider call was sent.

**Static review fixes:** Generation now captures the expected current plan pointer and transactionally compares it before updating project current-state pointers; racing/stale results are saved as non-current history. Plan version counters are stored per brief version, so stale work cannot shift another brief's sequence. Approval recomputes the content hash from the persisted plan payload and project visual style before changing status. Approval also requires a plan-hash-bound acknowledgement when estimated narration differs from target by more than `max(10 seconds, 25% of target)`.

**Phase 4 QA status (November 29, 2026):** Before the static review fixes, workspace typecheck/build, scene/plan schema boundary checks, emulator API flow, and fake-provider quota/concurrency checks passed. After the fixes, workspace typecheck/build and `git diff --check` pass. The focused emulator regression attempt was blocked because the command sandbox returned `EPERM` connecting to localhost:9099; no temporary emulator account or record was created. Browser editor interaction could not be run because local browser use is disabled in Work settings. Steps 11.1–11.9 remain unchecked pending regression QA and review. Rendering remains unimplemented and is in Phase 5/6 feasibility work.

**Step 11.2 implementation:** Added `LocalMockPlanGenerator`, selected by default with no network or paid calls. It returns deterministic six-scene drafts for the Two Little Sparks/firefly story, binary search, and generic educational descriptions. Each scene uses only the versioned visual allowlist.

**Step 11.3 implementation:** Added authenticated `POST /v1/projects/{projectId}/plans`. It accepts the current brief version and optional current review context, can return a cached latest plan, validates provider output, saves a content hash and schema version, advances the current plan pointer atomically, and reports stale completion without making it current.

**Step 11.4 implementation:** Added a narration editor and a server-derived estimate at 130 words per minute. A broad mismatch tolerance now surfaces an explicit acknowledgement checkbox and the API enforces it before approval; it is not a render guarantee.

**Step 11.5 implementation:** Added scene cards for narration, caption, duration, and visual cues. Editors expose the applicable schema fields for title cards, concept maps, process flows, array searches, and allowlisted story illustrations; server validation remains authoritative.

**Step 11.6 implementation:** Added labeled move-up/move-down buttons for every scene, with disabled boundary states. Reordering changes contiguous order values and is persisted by saving a plan revision.

**Step 11.7 implementation:** Added `POST /plans/{planId}/revisions` with required `expectedVersion`. Each save creates a new plan ID/version and recalculated hash, marks the prior plan superseded, and clears stale approval/current-generation pointers. Old plan content remains in history.

**Step 11.8 implementation:** Added explicit hash-bound approval. The API recomputes the hash from saved fields and verifies current plan, brief version, draft status, and submitted hash in one transaction before setting the plan approved and moving the project stage. Timing mismatch acknowledgement is also required where applicable.

**Step 11.9 implementation:** Added an independently gated Gemini plan adapter with structured output, no grounding, timeout, strict shared parser, per-brief in-flight reservation, five-success/20-attempt daily caps, and content-free token/cost usage events. `PLAN_GENERATION_PAID_SERVICE_CONFIRMED=true` is separate from the review acknowledgement; live provider use remains disabled by default.
- [ ] **11.2 Add a mock plan generator.** Return a sample narration and ordered scenes for the love-story and coding examples.
- [ ] **11.3 Add plan-draft API operation.** Validate duration, scene count, field lengths, and allowed visual types before saving.
- [ ] **11.4 Build the script editor.** Let the user edit narration and see a readable estimated duration.
- [ ] **11.5 Build scene cards.** Let the user edit scene narration and visual cues one scene at a time.
- [ ] **11.6 Add scene reordering.** Persist order and make keyboard-accessible move-up/move-down actions available.
- [ ] **11.7 Save plan versions.** Preserve each meaningful edit as a new plan version with a content hash.
- [ ] **11.8 Add explicit plan approval.** Bind approval to the exact plan hash; changing content clears approval.
- [ ] **11.9 Connect the live plan provider.** Enable paid AI plan generation only after the schema and cost safeguards are reviewed.

### Phase 5 — Narration and renderer feasibility

- [ ] **12.1 Compare English voice candidates.** Listen to India/US English samples for pronunciation, naturalness, and cost.
- [ ] **12.2 Choose TTS provider and voice IDs.** Record availability, limits, terms, and expected per-video cost.
- [ ] **12.3 Render one narrated 30-second sample.** Measure actual audio timing and inspect caption sync.
- [ ] **12.4 Compare renderer options.** Produce a 30-second love story and technical explainer using candidate scene renderers.
- [ ] **12.5 Decide MP4 settings.** Confirm aspect ratio, resolution, frame rate, codec, and render-time/memory limits from actual artifacts.
- [ ] **12.6 Decide media storage and retention.** Compare same-cloud storage with R2, sign URL behavior, lifecycle policy, and expected egress cost.
- [ ] **12.7 Record the pipeline ADR.** Update architecture and this roadmap with the selected provider/renderer choices before production integration.

**Phase 5 groundwork:** Added `samples/voice-evaluation.md` and canonical passages in `apps/worker/src/narration/voiceSamples.ts`, with a scorecard and local audition CLI for ElevenLabs and Google Cloud TTS. Both server-side adapters validate inputs/responses, bound request time and audio size, and classify retries as safe, never, or outcome-uncertain with corresponding billing risk; the ElevenLabs adapter also validates character timing. The CLI requires an explicit paid-request flag and writes outputs under a Git-ignored directory. An isolated Motion Canvas spike contains love story and technical explainer projects, but MP4 export and renderer benchmarks remain open. [`PHASE5_DECISIONS.md`](./PHASE5_DECISIONS.md) records desk research and provisional directions only: 16:9 720p/24fps H.264/AAC and private R2 are candidates, not final decisions. Voice listening, a narrated sample, renderer comparison, and measured benchmarks are still required before finalizing Phase 5.

### Phase 6 — Asynchronous generation

- [x] **13.1 Add generation resource schema.** Define durable statuses, stages, safe errors, attempt counts, and artifact metadata.
- [x] **13.2 Create a local fake worker.** Move a job through progress stages using deterministic sample output without external services.
- [x] **13.3 Add idempotent generation request.** Require approved plan/hash, quota reservation, and one active generation per project.
- [x] **13.4 Add queue integration.** Enqueue only project/generation IDs; authenticate worker delivery and bound retries.
- [x] **13.5 Add worker task validation.** Recheck owner-independent internal authorization, approved plan hash, and stage idempotency before work.
- [x] **13.6 Add narration stage.** Generate or load per-scene audio and record duration/usage without logging script text.
- [x] **13.7 Add captions.** Align captions to narration segments and validate readable timing.
- [x] **13.8 Add scene rendering.** Convert the allowlisted scene schema to the renderer prototype; do not execute model-generated code/markup.
- [x] **13.9 Assemble and verify MP4.** Combine animation/audio/captions, check stream metadata and playback, then mark ready.
- [x] **13.10 Upload private artifacts.** Store media under owner/project/generation-scoped private keys and save metadata only in Firestore.
- [x] **13.11 Add progress UI.** Poll the API with bounded backoff and keep progress visible after page refresh.
- [x] **13.12 Add failure and retry behavior.** Show safe messages; retry only eligible stages with idempotency and bounded attempts.

**Steps 13.1–13.12 implementation:** The shared generation contract is extended with a durable API request/status endpoint, idempotency-key mapping, approved-plan/hash verification, one-active-job check, monthly quota reservation/settlement, and an outbox record. A local worker polls that outbox; production dispatches Cloud Tasks with only project/generation IDs, using both immediate delivery and a scheduled outbox dispatcher with capped backoff and lease recovery. The task service verifies signed OIDC identity. Worker leases and generation-scoped cached scene audio protect duplicate delivery and safe retries. The staged pipeline records measured narration duration/usage without logging script text, creates validated WebVTT captions, renders only four allowlisted scene types through escaped SVG templates, assembles H.264/AAC MP4 with FFmpeg, checks it with FFprobe, and stores MP4/VTT under private local or R2-compatible keys. Google Cloud TTS uses refreshable Application Default Credentials from the worker service identity; the short-lived token environment variable is reserved for auditions. The dashboard restores the current job after refresh and polls from 2 to 10 seconds with bounded backoff. Local fake mode is deterministic at the content/scene level, uses silent audio, and makes no external calls; `demoMode` is always shown. Paid TTS mode is gated by explicit acknowledgement and credentials. **Typecheck/build passed; emulator and browser QA remain the runtime sign-off**, and renderer/output settings remain provisional pending Phase 5 evidence.

### Phase 7 — Result and cost controls

- [x] **14.1 Build the video result player.** Preview ready MP4 output with native keyboard-accessible controls and WebVTT captions.
- [x] **14.2 Add authorized download URLs.** Verify owner/project/generation state and issue five-minute signed API proxy URLs; never expose storage keys.
- [x] **14.3 Add delete-video-artifact action.** Tombstone the artifact and enqueue private-prefix cleanup while retaining workflow history.
- [x] **14.4 Add usage ledger.** Record provider, stage, measured narration/render/storage units, estimated cost, billing risk, and generation ID without content.
- [x] **14.5 Add per-user quota and spending caps.** Reserve count and configured TTS estimate transactionally before enqueue; enforce per-video, per-user-month, and global-month limits.
- [x] **14.6 Add retention cleanup.** Expire media after 30 days, retry private object deletion, and remove stale temp directories after 24 hours.
- [x] **14.7 Add project/account deletion workflow.** Preserve project and account data for 30-day recovery; account cleanup then deletes private media/Firestore before Firebase Auth.

**Steps 14.1–14.7 implementation:** Ready artifacts are served through owner-checked five-minute API proxy tokens with HTTP byte-range support and captions; the dashboard provides playback, download, and artifact deletion. TTS reservations use explicit operator-configured estimate rates/caps and integer USD micros, settle into a content-free per-generation ledger and per-user/global monthly counters, and fail closed when provider budgets are absent. Artifact deletion and expiry use a durable prefix-cleanup queue. Hourly scheduled media/project/account jobs handle 30-day retention and deletion; account deletion can be cancelled during the 30-day grace period, then removes private objects, Firestore records and dispatch pointers before deleting Firebase Auth. Worker temp directories older than 24 hours are cleaned as a crash backstop. API/DB/worker/privacy docs and local environment examples are updated. **Typecheck/build and Firestore emulator/browser QA remain the next acceptance checks; production requires private storage, signing secret, public API origin, spend caps, indexes, and scheduled jobs.**

**Phase 7 review follow-up (November 29, 2026):** R2 bulk deletion now throws on per-object response errors so media/project/account cleanup stays retryable. The deterministic signing fallback now requires `NODE_ENV=test`, or `NODE_ENV=development` with a loopback Firestore emulator; staging and other environments require a configured secret and public API origin. Fastify's router parameter limit is set to 1,024. In-process route injection verified a 263-character media parameter reaches the handler and returns safe 404 for an invalid token (not 414); staging mode without a signing secret returns safe 503. The Firebase emulators are stopped in this environment, so object streaming and worker cleanup were not runtime-verified in this follow-up. Browser QA remains open.

### Phase 8 — Release preparation

- [x] **15.1 Add operational logging and alerts.** Emit structured request/error, queue age, render failure, cleanup retry, and cost threshold events without logging user content or credentials.
- [x] **15.2 Prepare isolated staging environments.** Add separate Firebase/GCP, web, API, worker, secrets, and storage templates; actual cloud provisioning and verification remain an operator step.
- [x] **15.3 Prepare deployment for the public site/API/worker.** Select Cloudflare Pages and Google Cloud Run in `asia-south1`; add container builds, CI, deployment script, Cloud Tasks, scheduled jobs, and rollout instructions. Actual deployment awaits project IDs, domains, secrets, IAM, and credentials.
- [x] **15.4 Add product funnel events.** Measure project creation, completed review, approval, successful render, download, and video rating/category without storing descriptions or free text.
- [ ] **15.5 Run a small private beta.** Review quality, failure, time-to-video, and per-video cost before increasing capacity.
- [ ] **15.6 Complete launch readiness review.** A release checklist and rollback process are prepared; final review requires deployed environment evidence, provider/renderer decisions, accessibility review, beta results, and release-owner sign-off.

### Hybrid video quality — implementation started

- [x] Add a safe, structured story-scene visual with allowlisted environments, character types, emotions, actions, and props. No model-generated markup or scripts are accepted.
- [x] Add built-in vector cartoon characters and scene art, plus editable story-scene fields in the plan review UI. This first pass uses no image/video generation API.
- [x] Animate scene elements during rendering and report render progress after each scene; preserve narration, captions, private artifact handling, and MP4 verification.
- [ ] Generate and inspect a story and a technical explainer through the local Firebase/API/worker stack. Browser and runtime checks remain open.
- [ ] Expand the reusable art/action library and decide whether optional image generation would add enough value to justify its cost and consistency tradeoffs.
- [ ] Benchmark render latency, output size, and memory before adopting the animation renderer for production capacity.

The current increment extends the existing SVG/Resvg/FFmpeg worker renderer and adds a playful vector illustration path. Motion Canvas remains an isolated feasibility spike; a final renderer choice and any paid artwork/video provider remain open until comparable output and worker benchmarks are reviewed.

## Decisions intentionally left open

- Gemini model/data configuration and paid AI limits.
- TTS provider and final English voice set.
- Renderer and encoding approach.
- Final monthly/per-user cost caps; environment examples are placeholders pending rate and budget review.

**Step 15.1 implementation:** API logs are structured JSON with server request IDs and safe codes; signed media tokens and authorization headers are redacted. Generation completion/failure events carry opaque project/generation IDs, stage, attempts, elapsed/render time, artifact bytes, and safe outcome only. Cleanup and scheduled outbox commands emit named events with `INFO`/`WARNING`/`ERROR` severity and return nonzero when delivery failures, queue-age alerts, or cleanup retries require operator attention. The dispatcher measures the oldest due outbox row and warns at `GENERATION_QUEUE_AGE_ALERT_SECONDS` (default 300s). Accepted provider requests emit `generation_spend_threshold` when projected global monthly estimated spend reaches `GENERATION_SPEND_ALERT_THRESHOLD_PERCENT` (default 80%). Configure platform log-based alerts for warning/error severities and route them to an operator; application logs alone do not send notifications. Typecheck/build and safe-log inspection are the acceptance checks.

**Steps 15.2–15.6 implementation:** Environment-specific config examples and container deployment automation are in `infra/environments/` and `infra/deploy/`; the runbook selects Cloudflare Pages for static web and Cloud Run/Tasks/Scheduler in Mumbai for API, worker, and scheduled cleanup. The checked-in CI workflow runs typecheck/build. Funnel and feedback records are server-side, content-free, owner/project scoped, deleted by existing cleanup, and expire after 90 days; feedback is a rating and allowlisted category only. [`BETA_PLAYBOOK.md`](./BETA_PLAYBOOK.md) defines the invite-only cohort, scorecard, and pause conditions. [`RELEASE_READINESS.md`](./RELEASE_READINESS.md) records code completion separately from cloud/runtime evidence and keeps launch approval open until every gate passes. No cloud deployment or beta was performed from this workspace because isolated project IDs, domains, secrets, IAM, notification channels, and participants are not configured here.

These remaining provider and spend decisions do not block the directory scaffold. Resolve them before connecting paid or production services.

## Scaffold note

The workspace uses React, Vite, TypeScript, and Node.js 22.12+ or later. The local environment currently has Node.js 26.13.1 and npm 11.20.0. Workspace typecheck/build passed in the prior QA sign-off; later code changes require their own review before being marked complete.
