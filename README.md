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

## Current status

The public website, Google sign-in, protected dashboard, Firebase profile persistence, and creator-profile onboarding are implemented. Fastify has been selected for the API; Firebase Admin ID-token verification and safe problem responses have been implemented and are awaiting review. Project CRUD, AI review, script/scene approval, video generation, and video downloads are still planned work. See the [implementation plan](./IMPLEMENTATION_PLAN.md) for the exact step and [project handoff](./PROJECT_HANDOFF.md) for the full history and account-transfer notes.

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
