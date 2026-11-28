# Pipeline and Feasibility Spike

**Status:** First visual prototype generated; voice comparison kit prepared; actual TTS voice audition and end-to-end narration proof remain open
**Date:** November 29, 2026
**Related documents:** [PRD.md](./PRD.md) · [Architecture Options](./ARCHITECTURE_OPTIONS.md) · [Architecture Design](./ARCHITECTURE.md)

Phase 5 comparison details and provisional decisions are maintained in [`PHASE5_DECISIONS.md`](./PHASE5_DECISIONS.md).

**Cost direction update:** The user's strict zero-cost constraint is superseded. Prefer a low-cost, dependable public MVP with explicit spending controls.

## 1. Purpose

This document maps the approved MVP journey and records the initial feasibility work. The first research pass assumed no paid services; the user has since relaxed that constraint. Pricing and recommendations below reflect the updated low-cost direction. This remains a desk spike based on official documentation and a quick check of the development workspace; it is not a working end-to-end prototype or a benchmark of generated-video quality.

## 2. End-to-end pipeline

```mermaid
flowchart LR
    A[Google sign-in] --> B[Create or reopen project]
    B --> C[Enter description and duration]
    C --> D[AI review: clarity, completeness, likely accuracy]
    D --> E[User revises or accepts suggestions]
    E --> F[Draft script and scene outline]
    F --> G[User edits and approves]
    G --> H[Generate narration]
    G --> I[Render animated diagram scenes]
    H --> J[Combine narration, captions, scenes]
    I --> J
    J --> K[Preview and download MP4]
    K --> L[Keep project or delete generated video]
```

### Pipeline stages and boundaries

| Stage | Input | Work performed | Persisted output | User control / failure behavior |
| --- | --- | --- | --- | --- |
| Sign-in | Google account | Authenticate and establish project owner | User identity | Sign-in failure gives retry and guest-independent help text; project actions require sign-in. |
| Project setup | Description, optional title, duration | Validate size and required fields | Draft project | Save draft as edits occur; enforce configurable input and duration limits. |
| Review | Description | Find ambiguity, omissions, and possible factual/technical concerns | Review findings and source revision | Suggestions remain advisory; user edits or reruns review. |
| Plan generation | Current description and review context | Produce narration script and ordered scene descriptions | Versioned script and scenes | User edits, revises, and explicitly approves before generation. |
| Voice generation | Approved narration and selected English voice | Produce a persistent audio asset | WAV or other intermediate audio | Fail with reason and retry; no silent substitution of a different voice. |
| Scene rendering | Approved scene outline | Draw simple diagrams and transitions | Scene video frames/segments | Deterministic template rendering; avoid arbitrary generated imagery in MVP. |
| Assembly | Scene output, voice, captions | Synchronize timing, mix audio, encode final video | MP4 and metadata | Track progress and retain error state; prevent duplicate concurrent jobs. |
| Delivery | Ready video | Stream preview and serve download | User-accessible MP4 | Owner-only access; user can delete the media asset separately from project plan. |

### Suggested internal job states

`draft` → `reviewing` → `plan_ready` → `approved` → `queued` → `generating_audio` → `rendering_scenes` → `assembling` → `ready`

Any generation stage can transition to `failed` with a stage identifier, retry eligibility, and a user-readable message. Deleting only the video transitions a ready project to `plan_ready` (or equivalent video-deleted state) while retaining the approved plan.

## 3. Desk spike: findings

### AI review and script generation

- A local model runner such as Ollama can run models without a per-request cloud API charge; this shifts cost to the operator's hardware, electricity, setup, and model download. Model size and speed depend on available memory and hardware. See [Ollama quickstart](https://docs.ollama.com/quickstart) and its [local model notes](https://docs.ollama.com/gpu).
- A hosted free tier may be useful for prototypes, but it is an external quota, can change, and is not a durable guarantee for a public product. Do not make the product depend on a specific free AI quota until it is verified at implementation time.
- A local model on the developer's machine does not automatically serve a public website. For public users, either inference must run on their device, a hosted service must be used within a hard no-billing cap, or AI features must be limited/disabled when capacity is unavailable.

**Finding:** Hosted AI is now practical to explore. A small, capable model should make the review and planning token cost only a few cents per video. We still need to benchmark quality and verify the model's data handling before choosing it.

### Google sign-in and project persistence

- Google Identity Services documents web sign-in and supported browser behavior: [Google Identity Services web guides](https://developers.google.com/identity/gsi/web).
- Firebase documents a no-cost Spark plan and states that most Authentication options, including social sign-in, are no-cost; quotas and product availability should be rechecked before launch. See [Firebase pricing plans](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans) and [Firebase Authentication](https://firebase.google.com/docs/auth).
- Firebase can support sign-in and limited project metadata persistence within its free plan. Generated media storage and download bandwidth have separate quotas/conditions, so storing every generated video indefinitely is not assumed to be free.

**Finding:** Google sign-in and project records have low-cost/no-cost managed options at MVP scale. Generated media storage and download bandwidth should be modeled separately; object storage with predictable egress pricing is preferable to keeping videos on an application server.

### Narration / voiceover

- Browser speech synthesis can expose whatever voices are available on the user's device. The set of voices is device-dependent, so it cannot promise a consistent Indian-English/American-English set. See [MDN `SpeechSynthesis.getVoices()`](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesis/getVoices).
- Browser speech synthesis is designed for playback, not a reliable downloadable narration asset; a prototype must verify a way to capture/export the generated audio before choosing it for MP4 assembly.
- Local TTS such as Piper can create persistent audio files without per-generation cloud charges. The original Rhasspy repository is archived and points to a successor; voice models have their own licenses, and some may impose restrictions. See [Piper repository status](https://github.com/rhasspy/piper) and [Piper voice model guidance](https://github.com/OHF-Voice/piper-voices).

**Finding:** A consistent exported voiceover is feasible through hosted TTS for a small variable cost. Compare voice quality and pricing for Indian and American English, and verify commercial usage terms. Browser speech synthesis is a playback fallback, not a reliable downloadable-video path. The reproducible listening kit is in [`samples/voice-evaluation.md`](./samples/voice-evaluation.md). Disconnected server-side ElevenLabs and Google Cloud TTS adapters plus an explicitly confirmed local sample-generation command are available; no provider request has been made and the adapters are not part of the app generation workflow.

### Animation and video encoding

- Simple animated diagrams can be rendered from a constrained scene schema using SVG/canvas or HTML/CSS. This avoids per-scene image-generation charges and makes output more predictable.
- FFmpeg can assemble audio and rendered video, but licensing depends on build configuration; official FFmpeg guidance distinguishes LGPL and optional GPL components. See [FFmpeg legal considerations](https://ffmpeg.org/legal.html).
- Running FFmpeg on a public server creates compute and storage needs that a tiny serverless free tier may not support. For example, Cloudflare Workers Free currently documents 10 ms CPU per request, which rules out using a Worker as the actual video-rendering worker. See [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/).
- Client-side encoding may avoid hosted render costs, but browser codec support, memory, long render times, and MP4 muxing must be tested. WebM may be easier to create in-browser but would differ from the PRD's MP4 requirement.

**Finding:** Template-based animation is feasible. A public service that renders arbitrary videos entirely on a free serverless plan is not a safe assumption. Test client-side rendering/encoding or plan for user-provided compute before fixing architecture.

## 4. Workspace check

At the time of the spike, the workspace contains the PRD only and has no existing application code. `ffmpeg`, `ollama`, `espeak`, and `piper` were not found on the current PATH; Docker and Python are present. This only describes the current development environment and does not establish what can be installed or deployed for free.

## 5. Revised feasibility conclusion

The user flow and deterministic animated-diagram format are technically plausible. A low-cost public product is now much more realistic because hosted AI and TTS can be used for quality and consistency, while rendering can use ordinary CPU compute. There is still no working prototype or measured cost per completed video. The largest unknown is render time and outbound media delivery, rather than the cost of language-model tokens.

### Recommended architecture direction to investigate

1. Use managed authentication and project metadata at low volume; configure billing alerts and hard application quotas before public access.
2. Keep generated artifacts with an explicit retention period and let users delete them; object storage with low/no egress fees is a good fit.
3. Render from a constrained scene schema, not arbitrary footage or generated images.
4. Prefer paid API usage for AI and narration, with small per-project limits and cost shown before generation. Initial published rates suggest the model and voice charges can stay in the range of cents per short video.
5. Benchmark a CPU video-rendering job and include storage, delivery, retries, and provider pricing in the cost estimate before finalizing the architecture.

## 6. Initial price estimate (USD)

These are estimates from published pricing checked November 28, 2026. They exclude applicable taxes, currency conversion, discounts, regeneration, retries, and workload-dependent compute. Recheck prices before coding against a provider and again before launch.

### Variable cost per 60-second video

| Cost area | Estimate | Basis and caveat |
| --- | ---: | --- |
| AI review + script/scene plan | About **$0.02–$0.05** | Budget 10k input + 4k output tokens across review and planning. Gemini 3.8 Flash is listed at $0.75/$3.75 per million input/output tokens through Dec. 31, 2026, then $1.50/$7.50 from Jan. 1, 2027. Actual prompts/revisions change this. |
| Narration | Planning range **$0.016–$0.064** | Approx. 1,000 characters. Google Cloud TTS Neural2 is listed at $16 per million characters; ElevenLabs API pricing currently lists candidate models from $0.04–$0.08 per 1,000 characters. Exact product/model rates, included quotas, and voice access depend on provider account and must be rechecked before live calls. |
| Rendering | **Not measured** | CPU render time and memory have not been benchmarked. Cloud Run has a monthly free CPU/memory allowance, but billing setup and deployment region matter; usage beyond allowance is billed. |
| Media storage/delivery | Likely **$0 at small scale** if within included usage | Cloudflare R2 lists 10 GB-month standard storage, request allowances, and no egress fee in its free allowance; above the included usage storage is $0.015/GB-month and operations are charged. |
| Auth, project metadata, static site | Likely **$0 at small scale** | Firebase/Cloudflare free allowances can cover a prototype, subject to current terms and quotas. |

**Working variable budget:** approximately **$0.04–$0.09 per 60-second generation** before rendering, retries, and taxes. Use **$0.15 per video** as a cautious initial internal budget until a real render is measured. 30- and 90-second videos scale roughly with narration length and may have similar AI planning costs. A regeneration or user-requested extra review incurs additional variable usage.

This AI estimate covers model-based review and planning only. It does not include web search or source-grounded fact checking. For the first version, describe accuracy checks as possible issues surfaced by the model, not verified fact checks; source verification would need its own feature and cost estimate.

At 100 completed 60-second videos/month, the current estimate implies roughly **$4–$9/month** for AI and voice before render, storage, hosting, and taxes; budgeting at the cautious $0.15/video cap would reserve $15. This is a planning range, not a guaranteed invoice.

### Candidate low-cost implementation path

Use this as the starting point for architecture, not a final vendor lock-in:

- **Web hosting:** Cloudflare Pages for the static web app.
- **Accounts and project records:** Firebase Authentication with Google sign-in and Firestore.
- **AI review and plan:** a paid-tier Gemini API model behind a server-side provider adapter.
- **Narration:** first compare Google Cloud Text-to-Speech Neural2 English India/US voices with ElevenLabs Flash/Turbo; use one provider for the first release.
- **Rendering:** asynchronous Cloud Run job using a constrained scene schema and FFmpeg; prototype and measure CPU time, output size, and region-specific transfer.
- **Video storage:** Cloudflare R2 with signed access and a defined retention policy, or a same-cloud object store if simplicity outweighs egress cost.

This combines managed services to reduce operations work. It adds some cross-provider integration and billing configuration. A simpler all-Google deployment may be preferable if the initial render/download cost difference is negligible; compare both during architecture design.

### Cost controls recommended for launch

- Set a monthly provider spending alert and an application-level monthly spend ceiling.
- Limit each user to a small number of concurrent and monthly generations during beta.
- Show a cost estimate before generation and require confirmation if retries will incur another charge.
- Cache approved-script narration and intermediate outputs so reruns do not repeat unchanged steps.
- Set a finite video retention policy and delete media objects when users delete videos/projects.
- Use provider keys only on the backend; never expose them in browser code.
- For user privacy, use paid inference tier where the provider documents that paid prompts are not used to improve its products; review retention terms before launch.

## 7. Implementation spike acceptance criteria

The next spike should use one short sample explanation and demonstrate:

- Google sign-in on a public web origin or a documented local-development equivalent.
- Project metadata can be saved and reloaded for the signed-in owner.
- Description review and script/scene plan generation complete through the proposed AI path.
- User can edit and approve the generated plan.
- A consistent English voice is synthesized into an audio file with a reviewed model/license.
- At least two simple diagram scenes render and combine with captions and narration.
- A video file downloads and plays in a mainstream desktop browser.
- The full flow completes with measured provider usage and no unexpected charges; quota/spend-ceiling behavior is explicit.
- Measure time, artifact size, memory/CPU use, and setup steps on the available development machine.

## 8. Decisions carried forward

| Decision | Current direction | Verification still needed |
| --- | --- | --- |
| AI provider | Low-cost hosted API is acceptable | Choose model, verify pricing and data-handling terms, add spending safeguards |
| Voice | English; Indian/American options are preferred | Compare Google Cloud Neural2 TTS and ElevenLabs models using the saved evaluation scripts; terms, API voice availability, and account-specific usage must be checked |
| Video format | MP4 preferred by PRD | Client-side encoder feasibility and browser compatibility |
| Video retention | Retain generated files for a defined period and allow deletion | Set period and storage budget |
| Hosting | Low-cost public hosting is acceptable | Select region and deployment model; configure spending alerts/caps |
| Video generation | Simple diagrams from structured scenes | Benchmark server-side CPU rendering against client-side alternative |

## 9. First video prototype result

The first sample video is [`Two Little Sparks`](./samples/love-story/two-little-sparks.mp4), with the draft and scene plan documented in [its storyboard](./samples/love-story/storyboard.md).

- Generated a browser-recorded MP4 at 1280 × 720, 16:9, approximately 29.35 seconds, 5.3 MB.
- Used six simple animated scenes, on-screen captions, and a synthesized chime bed.
- Displayed the narration draft and scene outline beside the preview, approximating the proposed review/approval context.
- Browser-side recording worked in the available in-app browser, which reported MP4 support. Treat this as a single-browser proof, not proof of broad browser compatibility.
- Spoken narration and AI-generated review/scene planning were not included. The sample was hand-authored to validate visual style and timing.
- A local Swift/AVFoundation and system `say` attempt did not produce usable files in this environment, so the successful path used browser Canvas and MediaRecorder instead.

**What this validates:** simple diagram-style animation can create a downloadable-looking short MP4 without server-side rendering in this environment.  
**What remains open:** reliable MP4 support across target browsers, consistent TTS audio in the exported file, generated scene data rather than hand-coded scenes, accessibility/quality of captions, and server-side fallback for unsupported devices.

The first sample suggests we can test the user flow without locking a render vendor yet, but the next version should add an actual generated speech track and collect feedback on the emotional storytelling and pacing.

## 10. Sources checked

- [Ollama Quickstart](https://docs.ollama.com/quickstart)
- [Ollama GPU and local model information](https://docs.ollama.com/gpu)
- [Google Identity Services for web](https://developers.google.com/identity/gsi/web)
- [Firebase pricing plans](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans)
- [Firebase Authentication](https://firebase.google.com/docs/auth)
- [MDN Web Speech API voice availability](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesis/getVoices)
- [Piper repository](https://github.com/rhasspy/piper)
- [Piper voice models](https://github.com/OHF-Voice/piper-voices)
- [FFmpeg legal considerations](https://ffmpeg.org/legal.html)
- [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [Gemini Developer API pricing](https://ai.google.dev/gemini-api/docs/pricing/)
- [ElevenLabs API pricing](https://elevenlabs.io/pricing/api)
- [ElevenLabs text-to-speech API](https://elevenlabs.io/docs/api-reference/text-to-speech/convert)
- [ElevenLabs text-to-speech with timestamps](https://elevenlabs.io/docs/api-reference/text-to-speech/convert-with-timestamps)
- [Cloud Run pricing](https://cloud.google.com/run/pricing)
- [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/)
- [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/)
- [Google Cloud Text-to-Speech pricing](https://cloud.google.com/text-to-speech/pricing)
- [Google Cloud Text-to-Speech voices](https://docs.cloud.google.com/text-to-speech/docs/list-voices-and-types)
