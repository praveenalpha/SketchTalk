# Architecture Options and Tooling

**Status:** Options documented; recommended starting stack is provisional  
**Date:** November 28, 2026  
**Related documents:** [PRD.md](./PRD.md) · [Pipeline and Feasibility Spike](./PIPELINE_AND_FEASIBILITY.md) · [Architecture Design](./ARCHITECTURE.md) · [Database Design](./DATABASE_DESIGN.md)

## 1. Recommendation in brief

Build a conventional web app with a separate asynchronous video-generation worker. Keep each external service behind a small adapter so AI, voice, and media storage can be swapped without changing the product workflow.

| Area | Suggested starting option | Alternatives |
| --- | --- | --- |
| Web UI | React + TypeScript + Vite | Next.js if server rendering becomes useful |
| UI styling | Tailwind CSS | Plain CSS/modules; component kit can be chosen during UI implementation |
| Sign-in | Firebase Authentication, Google provider | Supabase Auth; direct Google Identity Services requires more auth/session work |
| Project database | Firestore | Supabase Postgres if relational queries/reporting become important |
| Backend/API | Node.js + TypeScript service | Python + FastAPI if the video pipeline becomes Python-heavy |
| AI review and planning | Gemini Flash API through backend | OpenAI mini-class model; local model for development only |
| Narration | Google Cloud Text-to-Speech Neural2; compare en-IN and en-US voices | ElevenLabs Flash/Turbo for voice quality comparison |
| Scene animation | Structured scene data rendered with Motion Canvas | SVG/Canvas plus FFmpeg for maximum control; Remotion if its license terms fit |
| MP4 encoding | FFmpeg in a background render worker | Browser/WebCodecs export if server rendering proves too expensive |
| Job queue | Cloud Tasks invoking a Cloud Run worker | Firestore-backed queue for a very early prototype; managed queue is safer for retries |
| App hosting | Cloudflare Pages for static UI | Firebase Hosting or another static host |
| API and render compute | Google Cloud Run service + Cloud Run Jobs | A single container platform with a background worker |
| Video object storage | Cloudflare R2 with signed URLs and retention policy | Google Cloud Storage if minimizing vendors matters more than egress pricing |
| Monitoring | Cloud Logging/Error Reporting plus provider usage metrics | Sentry for app exceptions; PostHog or Firebase Analytics for product funnel events |
| Automated checks | Vitest for logic; Playwright for browser flow | Add contract tests for provider adapters as integrations grow |

These selections are not a commitment. Validate them with a small sample generation before locking architecture.

## 2. Proposed component flow

```mermaid
flowchart LR
    U[User browser] --> WEB[React web app]
    WEB --> AUTH[Firebase Auth: Google]
    WEB --> API[Node API on Cloud Run]
    API --> DB[(Firestore: project + job state)]
    API --> LLM[Gemini API]
    API --> TTS[Cloud Text-to-Speech]
    API --> Q[Cloud Tasks]
    Q --> WORKER[Render worker on Cloud Run]
    WORKER --> SCENE[Motion Canvas scene renderer]
    WORKER --> FFMPEG[FFmpeg: audio + frames + captions to MP4]
    WORKER --> STORE[(R2 or Cloud Storage)]
    WEB --> STORE
```

### Request path

1. Browser signs in and obtains a Firebase identity token.
2. Browser saves project description and edits through the API; the API verifies the identity token and enforces per-user limits.
3. API calls the AI provider for review or plan generation and stores the structured response and token usage.
4. After user approval, API starts a generation job and records its state.
5. Worker creates narration, renders structured scenes, assembles captions/audio/video, uploads the MP4, and updates job state.
6. Browser polls or subscribes to job status, previews the file, and requests a short-lived signed download URL.

The backend owns provider credentials, authorization, quotas, and generation state. Provider API keys must never be shipped to the browser.

## 3. Tool choices by area

### Frontend

**React + TypeScript + Vite** is a good default for this dashboard-style product: it keeps the client focused on the stages, project editor, preview, and download. A static build can be served inexpensively. Choose Next.js if public pages need server rendering, SEO-heavy landing pages, or server-side routes. Do not choose both frameworks for the MVP.

### Sign-in and data

**Firebase Authentication + Firestore** is the shortest path to Google sign-in and per-user project storage. Firebase documents a direct Google provider flow for web and Firestore's free quotas. Keep project metadata and editable plan data in Firestore; store video binaries in object storage rather than database documents.

**Supabase Auth + Postgres** is the main alternative if relational querying or SQL is a stronger fit. It offers a more conventional relational model, but the Google OAuth configuration and storage setup still need to be implemented.

### AI

Call a low-cost hosted language model from the server. Require a JSON schema for review suggestions, scripts, and scene descriptions so bad output does not flow straight into rendering. Include only information needed for the task, limit input/output tokens, and track provider usage per project.

Gemini Flash is the initial price candidate in the feasibility document. OpenAI's mini-class models are a comparison option. Keep a provider interface such as `reviewBrief()`, `createPlan()`, and `revisePlan()` so model changes do not alter the UI or job model. The initial MVP accuracy check is advisory and model-based; it is not a sourced fact-check.

### Narration

Benchmark one Indian-English and one American-English voice from Google Cloud TTS and ElevenLabs before selecting a provider. Both produce downloadable audio assets that can be assembled into MP4. Use a single provider for launch, cache generated narration when the approved text and voice are unchanged, and include the exact voice choice in project metadata.

### Animation and MP4 generation

Use a constrained scene schema: title, text, diagram nodes, connectors, emphasis, and timing. This keeps the renderer deterministic and helps prevent the model from generating arbitrary executable code.

- **Motion Canvas** matches the animated explainer style and is MIT-licensed in its current repository. Its video exporter is relatively new, so verify export quality and behavior in the prototype.
- **SVG/Canvas + FFmpeg** has fewer framework assumptions and offers direct control over scenes and encoding, but requires more rendering code.
- **Remotion** is React-friendly. Its current licensing says individuals and small companies of up to three people can use its Free License, while the automated-render plan for organizations outside that eligibility is listed at $0.01 per render with a $100/month minimum. Verify eligibility and terms before using it in a public product expected to grow.

Regardless of animation framework, FFmpeg combines rendered frames, narration, and captions into MP4. Check the exact FFmpeg build configuration and its LGPL/GPL obligations before distribution; avoid GPL-only components unless intentionally accepted.

### Background jobs

Do not render a video inside a normal browser request. Save a job record and run the pipeline asynchronously. Cloud Tasks is a better MVP default than a custom queue because it provides delivery/retry behavior; Firestore stores user-visible job state, while the queue handles work dispatch. Ensure retries are idempotent so a retried job does not charge twice for unchanged narration or plan content.

### Hosting and storage

- Static UI hosting can use Cloudflare Pages or Firebase Hosting.
- Cloud Run can host the API and a separate render worker, scaling down when idle. Rendering cost depends on duration, resolution, concurrent jobs, and region; benchmark it.
- Store videos in object storage with private access, signed URLs, and a defined retention period. R2 has no internet egress fee under its pricing model, while Cloud Storage may be simpler if keeping the stack in Google Cloud is more valuable.
- Keep billing alerts and application-level per-user/monthly caps. A cloud provider budget alert may notify after usage; it is not itself a hard spending stop.

## 4. Why this stack fits the product

- The UI and approved scene plan remain separate from the generation provider.
- Generation is asynchronous, allowing progress, retries, and recovery after refresh.
- AI and TTS costs stay small and measurable per project.
- Rendering uses predictable templates instead of expensive generative video footage.
- User accounts and saved projects are handled by managed services rather than custom identity code.
- Video binaries are separated from structured project data and can have their own deletion/retention lifecycle.

## 5. Tradeoffs and risks

| Choice | Benefit | Cost or risk |
| --- | --- | --- |
| Gemini/OpenAI API | Better output quality and less setup than hosting a model | Per-token charges, provider dependency, sensitive text sent to provider |
| Cloud TTS/ElevenLabs | Consistent downloadable narration | Character charges and voice licensing/availability terms |
| Server-side render worker | Consistent MP4 and browser behavior | Compute, queue setup, render failures, media storage and egress |
| Managed auth/database | Faster and safer than hand-rolling accounts | Provider rules, quotas, and migration work if requirements change |
| R2 object storage | Predictable low egress costs | One more vendor and signed URL integration |
| Motion Canvas | Designed for visual explanations; MIT core repo | Newer exporter requires a quality and reliability spike |
| Remotion | Strong React-based video composition workflow | Licensing differs by company eligibility and automated product use |

## 6. Provisional decisions for the architecture phase

1. Use React + TypeScript for the first web UI.
2. Use Firebase Google sign-in and Firestore unless a concrete relational requirement appears.
3. Keep model/TTS calls and all credentials behind a backend API.
4. Use a structured, versioned scene format as the boundary between AI planning and the renderer.
5. Run generation as an asynchronous job with persistent status.
6. Prototype Motion Canvas and FFmpeg with a 60-second sample before choosing the production renderer.
7. Compare Google Cloud TTS and ElevenLabs on actual audio before selecting voice provider.
8. Track and cap cost per user and per generation from the first implementation.

## 7. Sources

- [Firebase Google sign-in for web](https://firebase.google.com/docs/auth/web/google-signin)
- [Firestore pricing and quotas](https://firebase.google.com/docs/firestore/pricing)
- [Gemini Developer API pricing](https://ai.google.dev/gemini-api/docs/pricing/)
- [Google Cloud Text-to-Speech pricing](https://cloud.google.com/text-to-speech/pricing)
- [Google Cloud Text-to-Speech voices](https://docs.cloud.google.com/text-to-speech/docs/list-voices-and-types)
- [ElevenLabs API pricing](https://elevenlabs.io/pricing/api)
- [Motion Canvas repository and license](https://github.com/motion-canvas/motion-canvas)
- [Motion Canvas video export](https://motioncanvas.io/docs/rendering/video/)
- [Remotion license and pricing](https://www.remotion.dev/docs/license/pricing)
- [FFmpeg legal considerations](https://ffmpeg.org/legal.html)
- [Cloud Run pricing](https://cloud.google.com/run/pricing)
- [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/)
- [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/)
