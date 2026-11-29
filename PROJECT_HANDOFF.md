# SketchTalk — Project History and Continuation Handoff

**Last updated:** November 29, 2026
**Purpose:** Carry the product context, decisions, implementation progress, and immediate next actions into another ChatGPT/Codex account or session.  
**Repository:** [praveenalpha/SketchTalk](https://github.com/praveenalpha/SketchTalk)  
**Current local branch:** `main`

## Latest continuation checkpoint — Phase 8 release preparation (November 29, 2026)

- Repository-side work for Phase 8 is implemented: isolated staging/production environment examples, Cloudflare Pages + Cloud Run deployment preparation in `asia-south1`, API/worker Dockerfiles, CI, Cloud Tasks and scheduled job deployment script, Cloud Monitoring log-match alerts, product funnel/feedback events, private beta playbook, and release readiness/rollback checklist.
- Product events cover project creation, completed review, plan approval, successful render, successful video download, and a rating/category submission. Events and feedback contain no prompt/script/free text, have a 90-day TTL, and are removed during project/account cleanup. The privacy page and API/DB docs were updated.
- `npm run typecheck`, `npm run build`, `git diff --check`, Firestore index JSON parsing, and deployment script `bash -n` passed. Vite retains the existing large-bundle warning (856 kB).
- The feedback client type errors found during typecheck were corrected. The final build passed after that change.
- Live staging/production deployment and the beta were not run: this workspace has Docker but no `gcloud`, Terraform, or Wrangler CLI, and no actual project IDs, domains, credentials, notification channels, or beta cohort are configured. Use [`infra/deploy/README.md`](./infra/deploy/README.md), [`infra/monitoring/README.md`](./infra/monitoring/README.md), [`BETA_PLAYBOOK.md`](./BETA_PLAYBOOK.md), and [`RELEASE_READINESS.md`](./RELEASE_READINESS.md) for the next environment-specific steps.
- Plan status: 15.1–15.4 repo preparation/implementation marked complete. 15.5 private beta and 15.6 final launch review remain open until deployed runtime evidence, Phase 5 voice/renderer decisions, accessibility review, cohort results, and release-owner approval are recorded.
- Before continuing, inspect `git status`, commit the Phase 8 changes, then push `main` if GitHub authentication is available. Do not enable paid production generation based on placeholders in the environment examples.

## Latest continuation checkpoint — November 29, 2026

- The user requested the complete Phase 4 batch (Steps 11.1–11.9). This batch adds the versioned plan/scene schema, deterministic mock story/coding planners, plan API and persistence, editor/reordering/versioned saves, hash-bound approval, and an independently gated Gemini planner.
- Shared policy and types live in `packages/contracts/scenePolicy.*` and `planPolicy.*`. API routes live in `apps/api/src/plans/planRoutes.ts`; plan editing UI is in `apps/web/src/features/dashboard/ProjectPage.tsx`.
- The local mock is the default. Live Gemini planning is disabled unless `PLAN_GENERATION_PROVIDER=gemini`, `GEMINI_API_KEY`, and `PLAN_GENERATION_PAID_SERVICE_CONFIRMED=true` are configured. Quotas are five successful plans and 20 attempts per user/day.
- Static review fixes now guard plan commits against a changed current pointer, allocate plan versions per brief, recompute approval hashes from stored fields, and require explicit acknowledgement for large narration/target timing gaps. Typecheck/build passed after these changes. A focused emulator regression attempt could not connect to localhost because the command sandbox returned `EPERM` for port 9099; no emulator accounts or records were created in that attempt. Browser editor interaction remains open because browser use is disabled in Work settings. No live provider call was sent. Keep Steps 11.1–11.9 unchecked pending regression QA and user review.
- Prior code review fixes are committed as `4250345`; prior scene schema checkpoint `a9ef2fe` is included in current history. Check `git status` and `git log` for the Phase 4 batch commit before continuing.
- Earlier review-flow combined QA and browser checks remain open. The cleanup worker needs scheduling, and generated media needs an object-storage cleanup adapter before production use.
- Phase 5 has started: `samples/voice-evaluation.md` and `apps/worker/src/narration/voiceSamples.ts` define repeatable story, technical pronunciation, and number/punctuation auditions. `apps/worker` has server-only ElevenLabs and Google Cloud TTS adapters plus a CLI requiring `--confirm-paid-requests`; outputs are ignored and uncertain outcomes leave duplicate-protection markers. No credentials are configured and no provider request was sent. Google Cloud TTS vs ElevenLabs, voice IDs, terms, and cost remain open pending listening comparison.
- Phase 5 desk research is recorded in `PHASE5_DECISIONS.md`: lead with Motion Canvas for a renderer prototype, compare Remotion, carry 720p/24fps H.264/AAC as provisional output, and prefer private R2 with 30-day artifact retention pending cost/URL/cleanup verification. An isolated Motion Canvas story/technical editor project is in `samples/render-spikes/motion-canvas/`; its build/typecheck and npm audit pass on Vite 6.4.6, but export could not run because local browser use is disabled. The plugin declares a Vite 4/5 peer range, so confirm its runtime editor compatibility before choosing it. Current environment also lacks local TTS credentials and `gcloud`. Do not claim Phase 5 complete until the real voice audition and render benchmark are captured.
- TTS static review follow-up: errors now distinguish safe retries from never-retry and outcome-uncertain cases, with explicit possible-billing risk for timeouts/ambiguous provider success. Alignment is omitted when invalid and is now length-capped, chronologically ordered, non-reversed, and limited to 600 seconds. Keep automatic retries disabled for uncertain results unless durable idempotency/deduplication is added.
- Phase 6 Step 13.1 is implemented locally: `packages/contracts/generationPolicy.js` defines a strict durable/public generation resource contract, allowlisted safe errors, bounded attempt/artifact metadata, and state consistency checks. Database/API docs and `IMPLEMENTATION_PLAN.md` are updated. Typecheck passes; generation API and worker execution remain unimplemented. The current Phase 6 next task is 13.2, a deterministic local fake worker.

This file is the portable continuity record. The product documents linked below remain the detailed source of truth for requirements, architecture, database shape, and API behavior. Do not put passwords, OAuth secrets, service-account JSON, or other credentials in this document or the repository.

## 1. Product in one minute

SketchTalk is a web app for turning a written idea or explanation into a short narrated animated video. The first audience is educators, developers explaining coding problems, and general educational creators. The MVP flow is:

1. User signs in and creates a project from a text description.
2. The app reviews the description for clarity, completeness, and possible accuracy issues. Findings are advisory, not authoritative fact-checking.
3. The app proposes a narration script and simple animated-diagram scene outline.
4. User edits and explicitly approves the outline.
5. A background pipeline generates English narration, captions, and an animated MP4 of 30, 60, or 90 seconds.
6. User previews and downloads the result; the user can delete the video artifact separately from the project.

The MVP is a public web application, with accounts, Google sign-in, saved projects, and a colorful, friendly visual direction inspired by animated explainers. Avoid expanding scope beyond the numbered plan without recording the decision.

## 2. Product decisions recorded so far

- **Name:** SketchTalk. The user reported that the domain was available; the exact domain was not recorded here.
- **Initial users:** educators, developers explaining coding problems, and creators of general educational content.
- **Input:** text typed or pasted by the user. Link ingestion was deferred; the brief can contain a problem, puzzle, solution, or explanation.
- **Visual output:** simple animated diagrams. Scene-level visual selection is outside the first MVP; the user reviews an outline.
- **Review:** clarity, completeness, and possible accuracy concerns; present uncertainty and suggestions without claiming verified correctness.
- **Generation lengths:** 30, 60, or 90 seconds.
- **Output:** narrated video with captions, preview, and download; sharing/publishing is deferred.
- **Language/voice:** English first, with Indian-English and American-English options as candidates pending voice/provider evaluation.
- **Accounts:** required for saved work; Google sign-in through Firebase Authentication.
- **Persistence:** Firestore for application records. Users may delete a generated video artifact separately from the project.
- **Platform:** web-first. Cost should be realistic and visible; the earlier absolute zero-cost constraint was relaxed, with provider and quota decisions deferred to feasibility steps.
- **Architecture:** React + TypeScript + Vite web app; Node.js + TypeScript API; Firebase Authentication; Firestore; separate asynchronous generation worker. AI, TTS, renderer, queue, hosting, storage, retention, and deployment choices remain candidates until their planned evaluation steps.
- **Design:** user reviewed and approved a colorful/cartoon-inspired Stitch direction, including a prominent home page and supporting account/product pages.

See [PRD](./PRD.md), [Architecture](./ARCHITECTURE.md), [Architecture Options](./ARCHITECTURE_OPTIONS.md), and [Pipeline and Feasibility](./PIPELINE_AND_FEASIBILITY.md) for the full rationale and open choices.

## 3. Work completed in order

### Product definition and prototypes

1. Discussed the idea and shaped an MVP around turning text into short narrated animated videos.
2. Listed MVP capabilities and answered product questions about audience, text-only input, animated diagrams, outline approval, advisory AI review, accounts, and download behavior.
3. Created the PRD and recorded later decisions on English narration, account approach, artifact deletion, cost realism, and public launch intent.
4. Compared architecture options and documented the proposed backend/video-generation pipeline.
5. Designed the Firestore data model and separately documented HTTP API contracts.
6. Generated and reviewed a love-story sample video to evaluate the end-to-end direction; the user confirmed they could hear the audio and approved continuing to architectural design.
7. Connected to Stitch and created/reviewed colorful UI designs for the home, sign-in, and product pages. The user approved the visual direction.

### Repository and application

8. Created the monorepo scaffold for web, API, worker, shared contracts, Firebase configuration, and product documentation.
9. Built the public landing page and privacy page. A QA pass found that `/privacy` initially returned the landing page; the route was corrected afterward.
10. Added Firebase Google sign-in, protected routes, sign-out, and profile persistence. Firebase project setup was guided interactively; the user selected Mumbai (`asia-south1`) for Firestore and authorized owner-only profile rules, which were published.
11. Added the signed-in empty dashboard and optional creator-type onboarding (educator, developer, storyteller, other).
12. QA reported a green typecheck/build for the earlier application state and signed off on the landing/auth/profile/dashboard onboarding work. QA noted that project creation and video generation were still future work.
13. Selected Fastify for the API foundation (ADR-011). Current API framework is Fastify 5.
14. Implemented the Firebase Admin ID-token boundary, safe problem responses, request IDs, and API local setup notes. A QA follow-up narrowed the public health exemption to `GET` only, fixed a TypeScript `unknown` error, and made the server entrypoint import-safe for in-process Fastify checks.
15. Added local Firebase Auth/Firestore Emulator configuration with a demo project ID, Admin Firestore client helper, opt-in web emulator wiring, and safe example environment files. During runtime setup, found and fixed a port collision by assigning API port 8081 while Firestore remains on 8080. Emulators, web app, and API are running locally. Typecheck/build pass. An emulator-issued token passed the API boundary and its UID was observed in a temporary in-process route; Firestore emulator REST accepted owner profile creation and read with the same UID (200/200). Browser-driven Google sign-in and the actual web SDK `ensureUserProfile` call remain untested.

### Important implementation limits

- Project CRUD, brief/review/plan workflow, generation worker, video playback/download, and deployment are **not implemented** yet.
- The API has public health endpoints and an authentication boundary; no product API routes have been added.
- Firebase Admin uses Application Default Credentials. No credential file should be committed. Protected API requests need the correct Firebase project ID and Admin credentials at runtime.
- The Admin verification call does not check token revocation on every request in this step.
- Step 6.2 has not been user-reviewed or marked complete in the implementation plan.
- After the QA follow-up and emulator configuration, `npm run typecheck` and `npm run build` passed. Fastify injection verified public GET health routes and 401 protection for `POST /v1/healthz` and a protected unknown route. A valid emulator token was accepted, and UID propagation was verified in a temporary in-process protected route. Firestore emulator owner profile create/read requests returned 200. The web build has a Vite warning that one minified client chunk exceeds 500 kB.
- Browser-driven Google sign-in and the actual browser SDK profile save remain unverified; REST calls confirmed emulator auth token acceptance and Firestore rules/data access. No protected product endpoint exists yet. The `tsx watch` dev command originally hit sandbox IPC EPERM; it now runs with the regular Node watch mode.

## 4. Repository map

- [PRD.md](./PRD.md) — product scope, users, workflow, and requirements.
- [ARCHITECTURE.md](./ARCHITECTURE.md) — proposed components, trust boundaries, and system design.
- [ARCHITECTURE_OPTIONS.md](./ARCHITECTURE_OPTIONS.md) — options and decision record.
- [DATABASE_DESIGN.md](./DATABASE_DESIGN.md) — Firestore collections and record schemas.
- [API_CONTRACTS.md](./API_CONTRACTS.md) — HTTP request/response and error contract.
- [AUTHENTICATION_SETUP.md](./AUTHENTICATION_SETUP.md) — Firebase web authentication setup.
- [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) — ordered, small implementation steps and current status.
- [PIPELINE_AND_FEASIBILITY.md](./PIPELINE_AND_FEASIBILITY.md) — video generation spike and provider/renderer questions.
- [apps/api/README.md](./apps/api/README.md) — API Admin credentials, emulator, health, and auth behavior.
- [samples/love-story/storyboard.md](./samples/love-story/storyboard.md) — sample storyboard.

## 5. Current implementation status

Completed and user-reviewed steps are checked in [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md). At handoff:

- Steps 0 and 1 (scaffold and local environment): complete.
- Public web experience and account flow through creator profile onboarding: complete and previously QA signed off.
- Step 6.1 (choose Fastify): complete.
- Step 6.2 (Firebase Admin token verification and API errors): user accepted after QA blockers were fixed; emulator token and UID propagation verified.
- Step 6.3 (Firestore access for local API development): user accepted; emulator available and owner profile create/read verified through REST. Browser Google sign-in UI remains an additional manual check.
- Step 6.4 (API authorization helpers): implemented and accepted by the user; shared helpers return verified identity and enforce generic 404 owner mismatch behavior.
- Step 7.1 (shared project types): user accepted after QA sign-off; public project/brief/list request and response types are in `packages/contracts`.
- Step 7.2 (create project): accepted by the user; `POST /v1/projects` creates owner-scoped project and brief records atomically.
- Step 7.3 (list projects): QA passed and accepted by the user; pagination, owner scope, errors, ordering, build/typecheck, and index manifest were verified. Emulator test data was removed.
- Step 7.4 (load project): QA passed and accepted by the user; ownership, current brief selection, not-found behavior, and safe resource shape were verified.
- Steps 7.5 and 7.6 (rename and soft-delete): QA passed November 29, 2026. Typecheck/build and emulator endpoint checks passed for validation, owner scope, unchanged brief history, atomic soft-delete, generic 404 behavior, list/detail/rename exclusion, and child-record retention. Emulator accounts and records were removed. Soft-delete does not purge media or child records.
- Step 8.2 (dashboard project list): partial QA pass. Typecheck/build and API client checks passed; browser verification of the visible states remains open because local browser control is disabled in Work settings.
- Step 8.3 (dashboard actions): API/client QA passed; browser QA remains open because local browser use is disabled in Work settings. The create/open/rename/delete flow, CORS, and client methods passed emulator/helper checks. The title/description code-point fix passed emoji boundaries and typecheck/build. Project open displays saved brief/settings; full editing remains later. The API uses exact-origin CORS via `WEB_ORIGINS`.
- Step 9.1 (brief policy): QA passed with one centralization gap. The dashboard client's duplicate duration list has been replaced with the shared duration policy in the Step 9.2 follow-up; rerun the client/typecheck/build checks.
- Step 9.2 (description form): implemented locally; the create form now submits optional title, description, duration, and selected narration voice. It uses shared policy labels/defaults and preserves entered values on API failure. Awaiting QA.
- Project creation, listing, detail retrieval, rename, and soft-delete (Steps 7.2–7.6): accepted by the user. Dashboard project listing/actions are implemented locally; brief policy is centralized, while editing, review, and video workflows remain planned.

The user's working preference is to proceed slowly, one numbered feature at a time, document decisions and results alongside implementation, and commit/push each accepted step to GitHub.

## 6. Git checkpoint and remote status

The latest observed `origin/main` is `5180698` (`feat(api): load owner-scoped project details`). Local `main` contains the rename, soft-delete, dashboard project-list, dashboard action, input-limit fix, shared brief-policy, and description-form commits and is seven commits ahead of the remote. The most recent push attempt could not resolve `github.com` in this environment.

To publish, authenticate GitHub Desktop/CLI for `praveenalpha/SketchTalk`, then from the repository run:

```sh
git status
git push origin main
```

Verify the remote branch contains the Step 7.5, 7.6, 8.2, 8.3, input-limit fix, Step 9.1, and Step 9.2 commits after GitHub access is available. Do not reset or force-push.

## 7. Continuing from a different ChatGPT Business account

This repository handoff preserves the project state, but changing the ChatGPT/Codex account does not itself transfer this conversation, tool connections, local workspace, or credentials. To continue from the Business account:

1. Sign in to the ChatGPT Business account/workspace in the desktop app.
2. Open the same local `VideoGenerator` repository if it is available there, or clone `https://github.com/praveenalpha/SketchTalk.git` after the local commits and handoff file are pushed.
3. Open this `PROJECT_HANDOFF.md` first, then [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md).
4. Confirm the checked-out branch and latest commit. Until local commits are pushed, the remote will not include the rename, soft-delete, dashboard list, or dashboard action features.
5. Reconnect Firebase/GitHub services in the Business account as needed. Never copy credentials into the repository or this handoff.
6. Steps 9.3, 9.4, and 10.1 passed QA. Steps 10.3–10.6 are implemented together; run combined typecheck/build, emulator, API boundary, and browser QA. Live Gemini remains disabled until its server-side key and paid-service acknowledgement are configured.

## 8. Immediate next actions

1. QA Steps 10.3–10.6 together: ownership, cache/force behavior, stale-version races, finding dispositions, UI uncertainty copy, provider config/schema, daily cap, and usage events.
2. Run typecheck/build and local emulator checks. Browser test review, accept/dismiss, edit, rerun, and reopen flows when available.
3. Configure live Gemini only after confirming the billing-enabled Google Cloud project and keeping its API key in local ignored configuration or a hosting secret manager.
4. Verify Step 9.4 reopen/refresh in a browser; rerun the Step 9.1 shared-duration check and complete browser checks for Steps 8.2–8.3 and 9.2–9.4.
4. Push all local commits when GitHub access is available.

