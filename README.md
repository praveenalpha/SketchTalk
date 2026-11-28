# SketchTalk

SketchTalk turns a written idea into a short narrated animated video. This repository is the starter workspace for the public web MVP.

## Project docs

- [Product requirements](./PRD.md)
- [Architecture](./ARCHITECTURE.md)
- [Database design](./DATABASE_DESIGN.md)
- [API contracts](./API_CONTRACTS.md)
- [Authentication setup](./AUTHENTICATION_SETUP.md)
- [Implementation plan](./IMPLEMENTATION_PLAN.md)
- [Pipeline feasibility notes](./PIPELINE_AND_FEASIBILITY.md)

## Scaffold status

The starter workspace is in place. It contains a minimal React/Vite web shell, a Node HTTP API shell with a health endpoint, a reserved generation-worker workspace, shared-contracts workspace, and Firebase configuration placeholders. Product features are not implemented yet.

## Local prerequisites

- Node.js 22.12 or newer. The current Vite major requires Node.js 20.19+ or 22.12+.
- npm 10 or newer.

Node.js is not currently available in the authoring environment, so dependencies have not been installed and the scaffold has not been run. Install Node.js first, then from the repository root run:

```sh
npm install
npm run dev:web
```

In separate terminals, the API shell can be started with `npm run dev:api`. The generation worker will remain an inactive boundary until its queue and task handler are implemented.

## Workspace commands

| Command | Purpose |
| --- | --- |
| `npm run dev:web` | Start the web shell on Vite's local development server. |
| `npm run dev:api` | Start the minimal API shell on port 8080. |
| `npm run typecheck` | Type-check configured workspaces. |
| `npm run build` | Build workspaces that define a build command. |

Copy `.env.example` to `.env.local` when you configure Firebase; see [Authentication setup](./AUTHENTICATION_SETUP.md). Keep service-account credentials and OAuth client secrets out of `VITE_*` variables and committed files. The public home page works without Firebase values; Google sign-in stays disabled until the Firebase project is configured.

## Architecture assumptions

The workspace follows the existing architecture draft: React + TypeScript + Vite for the web client, Firebase Authentication with Google sign-in, Firestore for project records, a Node + TypeScript API, and a separate asynchronous generation worker. Hosting, API framework, AI/TTS providers, render engine, and video object storage remain provisional decisions documented in the architecture and implementation plan.
