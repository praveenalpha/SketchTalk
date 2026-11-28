# Phase 5 — Narration and renderer feasibility record

**Reviewed:** November 29, 2026  
**Status:** Desk research recorded; live TTS audition and render benchmark still required before final vendor decisions.  
**Related:** [Implementation plan](./IMPLEMENTATION_PLAN.md) · [Architecture](./ARCHITECTURE.md) · [Pipeline spike](./PIPELINE_AND_FEASIBILITY.md) · [Voice evaluation kit](./samples/voice-evaluation.md)

## Phase status

| Step | Status | Evidence / remaining work |
| --- | --- | --- |
| 12.1 Compare English voices | **Prepared; listening pending** | Repeatable passages and scorecard exist. The local environment has no TTS credentials, so no sample audio was generated. |
| 12.2 Choose TTS provider and voices | **Open** | Compare actual Indian-English and American-English samples, confirm API voice access, provider account terms, and measured duration before choosing. |
| 12.3 Render one narrated 30-second sample | **Blocked on 12.1/12.2** | Need an approved voice sample and an audio/video renderer to measure duration and caption timing. |
| 12.4 Compare renderer options | **Motion Canvas prototype built; export comparison pending** | An isolated Motion Canvas editor project now contains a 30-second story and technical explainer and passes build/typecheck. Remotion and the existing browser Canvas sample remain comparison points. No MP4 export was completed because local browser use is disabled in this task. The prototype is on Vite 6.4.6 with zero reported npm audit advisories; the Motion Canvas plugin declares Vite 4/5 peer support, so editor compatibility must be checked before adoption. |
| 12.5 Decide output settings | **Provisional** | Carry forward 16:9, 1280×720, 24fps, H.264/AAC MP4 for the prototype; measure actual render time, memory, and browser playback before finalizing. |
| 12.6 Decide media storage and retention | **Provisional recommendation** | Prefer private Cloudflare R2 objects with short-lived signed access and 30-day artifact retention, subject to account setup and a signed-URL/delete proof. |
| 12.7 Record pipeline ADR | **Draft recommendation** | Keep provider/renderer adapters replaceable; prototype Motion Canvas, use Cloud Tasks + private Cloud Run worker, and store private artifacts in R2. Do not connect production generation until the blocked proofs pass. |

## TTS cost comparison

The figures below use approximately 400, 800, and 1,200 characters for 30, 60, and 90 seconds of narration respectively. Actual scripts, text normalization, retries, subscription quotas, taxes, and provider terms can change the result. Rates are a planning snapshot and should be rechecked before billable calls.

| Approximate length | Google Cloud Neural2 at $16 / 1M chars | ElevenLabs v4 Turbo at $0.04 / 1K chars | ElevenLabs v4 at $0.08 / 1K chars |
| --- | ---: | ---: | ---: |
| 30 seconds / 400 chars | $0.0064 | $0.016 | $0.032 |
| 60 seconds / 800 chars | $0.0128 | $0.032 | $0.064 |
| 90 seconds / 1,200 chars | $0.0192 | $0.048 | $0.096 |

Google currently lists Neural2 voices including `en-IN-Neural2-A` and US English Neural2 voices. ElevenLabs offers model-dependent character rates; exact API voice access depends on the account and voice configuration. Price alone does not decide the voice: intelligibility, pronunciation, pacing, and naturalness are the release criteria. See [Google pricing](https://cloud.google.com/text-to-speech/pricing), [Google supported voices](https://docs.cloud.google.com/text-to-speech/docs/list-voices-and-types), and [ElevenLabs API pricing](https://elevenlabs.io/pricing/api).

## Renderer comparison and recommendation

| Candidate | Fit for SketchTalk | Cost/licensing and limits | Status |
| --- | --- | --- | --- |
| Motion Canvas | TypeScript 2D/vector animation with generator-based timing; designed for explanatory animations and voiceover sync. Its FFmpeg exporter includes audio and can install FFmpeg with the package. | Main project is MIT licensed. The video exporter is documented as relatively new, so the prototype must test export reliability, timing, and memory. | **Lead candidate for the next prototype** |
| Remotion | React-based composition model fits the existing web stack; server renderer supports video/audio, and `<Audio>` can be placed in a timeline. | License is not OSI open source. Remotion currently describes a free license for individuals/small companies up to three people, with terms; larger-company automation pricing can have a $100/month minimum. Confirm eligibility before choosing for a public SaaS. | Comparison candidate |
| Browser Canvas + MediaRecorder | A previous love-story prototype exported an approximately 29-second, 1280×720 MP4 (about 5.3 MB) in the available browser. | No server render cost, but encoding, codec support, performance, and output depend on the user's browser/device. The existing sample has no spoken narration and was not tested broadly. | Proven visual fallback only |

**Recommendation:** prototype Motion Canvas first because the product is built around structured 2D diagrams and timed voiceover, and its current license is MIT. Keep Remotion as a React-oriented comparison. This is not a final renderer choice until both candidates render the same small love story and technical explainer and we compare output quality, time, memory, and audio sync. Sources: [Motion Canvas project/license](https://github.com/motion-canvas/motion-canvas), [Motion Canvas audio](https://motioncanvas.io/docs/media/), [Motion Canvas FFmpeg exporter](https://motioncanvas.io/docs/rendering/video/), [Remotion rendering](https://www.remotion.dev/docs/render), [Remotion license/pricing](https://www.remotion.dev/docs/license/pricing).

## Output and storage direction

- **Prototype target:** 16:9, 1280×720, 24fps, H.264 video with AAC narration. This carries forward the existing architecture proposal and sample resolution; it is not a measured final setting.
- **Storage candidate:** private Cloudflare R2 for video/audio artifacts. Current R2 docs list 10 GB-month storage, 1 million Class A operations, and 10 million Class B operations included monthly, with no internet egress fee; standard storage beyond the allowance is listed at $0.015/GB-month. An R2 subscription/account is required. Confirm current rates and test signed URLs before production. [R2 pricing](https://developers.cloudflare.com/r2/pricing/), [R2 access methods](https://developers.cloudflare.com/r2/get-started/).
- **Retention candidate:** 30 days for generated media, with user deletion available sooner. Keep plan/project metadata according to the already documented project-retention policy. Verify lifecycle cleanup deletes MP4 and temporary narration objects before declaring this complete.
- **Worker direction:** API validates the approved plan and creates a durable job; Cloud Tasks sends only identifiers to a private Cloud Run worker; worker generates narration, renders scenes, muxes/verifies MP4, uploads privately, and persists metadata/progress. Keep secrets in managed secret storage and provider calls behind adapters.

## Current blockers for empirical completion

This workspace has no `apps/worker/.env.worker.local` or `gcloud`; local browser use is disabled in this task. No provider calls have been made and no MP4 render measurements have been collected. The isolated Motion Canvas project bundles FFmpeg/ffprobe, but its video exporter is operated through the editor UI. The audition command is ready; create the ignored local worker environment and run **one** sample first to confirm expected spend and voice quality. After the voice is selected, export the same approved 30-second plan with Motion Canvas and compare it with the browser Canvas baseline, then use the actual outputs to close Steps 12.3–12.7.

The sample command intentionally requires `--confirm-paid-requests` and writes files only to the ignored `apps/worker/voice-evaluation-output/` directory. See [worker audition instructions](./apps/worker/README.md) and the [Motion Canvas spike README](./samples/render-spikes/motion-canvas/README.md).
