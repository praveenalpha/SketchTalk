# SketchTalk

SketchTalk turns a written idea into a short narrated animated video. This repository contains the public web MVP and the implementation workspace for the remaining product workflow.

## Project docs

- [Product requirements](./PRD.md)
- [Architecture](./ARCHITECTURE.md)
- [Database design](./DATABASE_DESIGN.md)
- [API contracts](./API_CONTRACTS.md)
- [Shared API contracts](./packages/contracts/src/index.ts)
- [Authentication setup](./AUTHENTICATION_SETUP.md)
- [Implementation plan](./IMPLEMENTATION_PLAN.md)
- [Project history and continuation handoff](./PROJECT_HANDOFF.md)
- [Pipeline feasibility notes](./PIPELINE_AND_FEASIBILITY.md)
- [Phase 5 decision record](./PHASE5_DECISIONS.md)
- [Deployment runbook](./infra/deploy/README.md)
- [Private beta playbook](./BETA_PLAYBOOK.md)
- [Release readiness checklist](./RELEASE_READINESS.md)

## Current status

The app includes Google sign-in, owner-scoped project/brief/review/plan workflows, approved-plan video generation, preview/download, deletion and retention workflows, and a local fake generation mode. The live AI/TTS paths remain separately gated. Phase 8 repository preparation adds isolated staging/production templates, Cloudflare Pages and Cloud Run deployment instructions, containers, CI, Monitoring alert policies, content-free funnel/feedback events, a beta playbook, and a release checklist. **No cloud environment or private beta has been deployed from this repository yet.** Phase 5 voice/renderer evidence and runtime/browser QA are still open, so production provider mode is not approved. Track work in the [implementation plan](./IMPLEMENTATION_PLAN.md), [Phase 5 decision record](./PHASE5_DECISIONS.md), [deployment runbook](./infra/deploy/README.md), and [project handoff](./PROJECT_HANDOFF.md).

## Local prerequisites

- Node.js 22.12 or newer. The current Vite major requires Node.js 20.19+ or 22.12+.
- npm 10 or newer.

From the repository root, install dependencies and start the web app:

```sh
npm install
npm run dev:web
```

In a separate terminal, the API can be started with `npm run dev:api`. For the local generation pipeline, see [apps/worker/README.md](./apps/worker/README.md) and the emulator setup.

## Workspace commands

| Command | Purpose |
| --- | --- |
| `npm run dev:web` | Start the web shell on Vite's local development server. |
| `npm run dev:api` | Start the Fastify API on port 8081 (Firestore emulator uses 8080). |
| `npm run typecheck` | Type-check configured workspaces. |
| `npm run build` | Build workspaces that define a build command. |

Copy `.env.example` to `apps/web/.env.local` when configuring a real Firebase web app; see [Authentication setup](./AUTHENTICATION_SETUP.md). Keep service-account credentials and OAuth client secrets out of `VITE_*` variables and committed files. The public home page works without Firebase values; Google sign-in stays disabled until the Firebase project is configured.

For isolated local auth and Firestore data, use the [Firebase Emulator setup](./apps/api/README.md#local-firebase-emulator-setup). The emulator project uses `demo-sketchtalk-local` and does not need production credentials.

## Architecture assumptions

The selected deployment layout is Cloudflare Pages for static web and Google Cloud Run in `asia-south1` for API, private worker, and scheduled jobs, with distinct Firebase/GCP projects per environment. R2 is the current private media target. TTS voice/provider and production renderer remain provisional until Phase 5 evidence is reviewed. See [architecture ADRs](./ARCHITECTURE.md) and the [deployment runbook](./infra/deploy/README.md).
