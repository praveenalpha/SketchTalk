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

## Current status

The public website, Google sign-in, protected dashboard, Firebase profile persistence, project CRUD, brief editing/review, and Phase 4 script/scene plan drafting, editing, versioning, and approval are implemented. The local mock planner is the default; live Gemini planning is separately gated and disabled unless configured. Phase 4 typecheck, build, schema, emulator API, and fake-provider quota/concurrency checks passed; browser editor interaction remains unverified because browser access is disabled in Work settings. Phase 5 has TTS audition tooling and documented provisional choices, but no voice sample or renderer benchmark has been generated yet. Production rendering, narration, and downloads remain future steps. See the [implementation plan](./IMPLEMENTATION_PLAN.md), [Phase 5 decision record](./PHASE5_DECISIONS.md), and [project handoff](./PROJECT_HANDOFF.md) for current status.

## Local prerequisites

- Node.js 22.12 or newer. The current Vite major requires Node.js 20.19+ or 22.12+.
- npm 10 or newer.

From the repository root, install dependencies and start the web app:

```sh
npm install
npm run dev:web
```

In a separate terminal, the API can be started with `npm run dev:api`. The generation worker remains inactive until its queue and task handler are implemented.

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

The workspace follows the architecture draft: React + TypeScript + Vite for the web client, Firebase Authentication with Google sign-in, Firestore for project records, a Node + TypeScript API, and a separate asynchronous generation worker. Fastify is selected for the API. Hosting, AI/TTS providers, render engine, and video object storage remain provisional decisions documented in the architecture and implementation plan.
