# Product Requirements Document: SketchTalk

**Status:** Draft v1  
**Date:** November 28, 2026  
**Product type:** Web application  
**Product name:** SketchTalk  
**Domain:** User reports a domain is available; exact domain not recorded yet

**Related planning and sample:** [Pipeline and Feasibility Spike](./PIPELINE_AND_FEASIBILITY.md) · [Architecture Options](./ARCHITECTURE_OPTIONS.md) · [Architecture Design](./ARCHITECTURE.md) · [Database Design](./DATABASE_DESIGN.md) · [API Contracts](./API_CONTRACTS.md) · [Love-story sample video](./samples/love-story/two-little-sparks.mp4) · [Sample storyboard](./samples/love-story/storyboard.md)

## 1. Summary

The product helps people turn a written explanation into a short, narrated animated video. A user submits a description, receives AI suggestions about its clarity, completeness, and likely accuracy, edits and approves a script and scene outline, then generates, previews, and downloads the video.

The initial audience includes educators, developers explaining coding problems, and creators preparing general educational content. The MVP should validate that users can move from an idea to a useful video through a reviewable and understandable workflow.

## 2. Problem

People with useful knowledge or ideas may not have the time or production skills to make a clear video. Existing video creation workflows can require scripting, visual design, narration, editing, and export skills. This product aims to turn a written explanation into a guided video creation process while keeping the user in control of the explanation before generation.

## 3. Goals

- Let a user create a short video from a written description without video editing expertise.
- Help users improve their source description before generating.
- Give users a chance to inspect and edit the proposed narration and scene sequence.
- Generate a simple animated diagram-style video with voiceover and captions.
- Let signed-in users save projects, return to them, preview results, and download the finished video.

## 4. Non-goals for the MVP

- Video publishing or direct sharing to YouTube or other platforms.
- Pasted links, document uploads, or importing external content.
- Recording or transcribing spoken input. MVP input is typed or pasted text.
- Scene-by-scene choice of visual assets or detailed timeline editing.
- Cinematic, photorealistic, or unrestricted custom animation.
- Team workspaces, collaboration, brand kits, or advanced analytics.
- Guaranteed factual correctness. AI review is advisory and users remain responsible for approving content.

## 5. Target users and use cases

### Primary audience

Educators, developers, and content creators who want to explain a concept, solution, puzzle, or process in a short video.

### Example use cases

- A developer describes a coding problem and solution and creates a narrated walkthrough.
- An educator explains a concept and creates a visual lesson.
- A creator describes a puzzle or general-interest topic and creates an animated explainer.

The MVP is intentionally broad in audience but narrow in production format: a short, narrated explainer using simple animated diagrams.

## 6. Product principles

- **User approval before generation:** No video is generated until the user approves the script and scene outline.
- **Transparent suggestions:** Explain what may be unclear, missing, or questionable; do not claim that AI validation proves correctness.
- **Simple by default:** Use a consistent animated-diagram format rather than offering a complex editor.
- **Recoverable work:** Save projects and generation status so a user can return after leaving or refreshing the page.

## 7. Core user journey

1. User creates an account or signs in.
2. User opens the dashboard and starts a project.
3. User enters a title (optional) and a written description of the idea or explanation.
4. User selects a target duration: 30, 60, or 90 seconds.
5. The system reviews the description and returns suggestions about clarity, completeness, and possible factual or technical issues.
6. User edits the description, accepts or dismisses suggestions, and reruns review if desired.
7. The system drafts a narration script and ordered scene outline.
8. User edits the script and scene outline, reviews estimated duration, and approves the plan.
9. The system generates voiceover, captions, and simple animated diagrams, then combines them into a video.
10. User sees generation progress, previews the finished video, and downloads an MP4.

## 8. Functional requirements

### 8.1 Account and dashboard

- Users can create an account, sign in, and sign out.
- Each user sees only their own projects.
- Dashboard lists projects with title, last-updated time, and status: Draft, Reviewing, Ready to generate, Generating, Ready, or Failed.
- Users can create, rename, reopen, and delete their projects.
- Project content and status persist across sessions.

### 8.2 Description and video settings

- User can enter or paste a text description.
- User can optionally give the project a title; otherwise a title can be suggested from the description.
- User can choose 30, 60, or 90 seconds as the target duration.
- MVP uses one default animated-diagram visual style.
- MVP supports English narration, with a small selection of English voice variants such as Indian English and American English, subject to the selected provider's availability and price.
- Project titles are limited to 120 Unicode code points after trimming. Descriptions are limited to 10,000 Unicode code points after trimming.
- MVP supports 30-, 60-, and 90-second targets; the new-project form starts at 60 seconds.
- The interface communicates text length limits and any relevant generation constraints using the same Unicode code-point counting behavior as the API.

### 8.3 AI review

- Review identifies unclear, incomplete, or ambiguous parts of the description.
- Review can flag likely factual or technical concerns and identify uncertainty.
- Each suggestion includes a short reason and, where useful, a proposed improvement or follow-up question.
- User can accept, dismiss, or manually incorporate suggestions.
- User can edit the source description and rerun review.
- Review output is advisory and must not be presented as a correctness guarantee.

### 8.4 Script and scene outline

- The system generates a narration script and ordered scene outline from the current description.
- Each scene includes narration text and a concise visual/animation description.
- User can edit the script and scene descriptions before approval.
- The interface shows estimated duration and indicates when the script appears too long or short for the selected target.
- User explicitly approves the plan before generation begins.
- User can go back and revise the description or plan before approval.

### 8.5 Video generation

- Generation uses the approved script and scene outline.
- Output includes voiceover, synchronized captions, and simple animated diagrams.
- User sees status/progress and can leave the page without losing the project state.
- On failure, the project shows a useful error and a retry action.
- The system prevents duplicate generation requests for the same in-progress project.

### 8.6 Preview and download

- A completed video can be played in the application.
- User can download the video as MP4 at a defined default resolution (720p proposed; confirm during implementation planning).
- User can delete a generated video file without deleting the associated project, script, or scene outline.
- The app shows a clear state if a video is still processing, unavailable, or failed.
- Download access is limited to the project owner.

## 9. UX and content requirements

- Present the creation flow as clear stages: Description, Review, Plan, Generate, and Result.
- Preserve edits when users move between stages.
- Clearly distinguish user-provided text, AI suggestions, and generated content.
- Show review uncertainty in plain language and avoid implying professional or authoritative fact-checking.
- Make it clear that generated narration and visuals are based on the user's approved plan.
- Provide actionable empty, loading, success, and error states.

## 10. Non-functional requirements

- **Privacy:** Projects and generated media are private to their owner by default.
- **Reliability:** Project state and generation status survive browser refreshes and temporary navigation away.
- **Security:** Authentication and authorization protect project data and download endpoints.
- **Performance:** Dashboard and saved project details should load promptly; long-running generation must be asynchronous with visible status.
- **Accessibility:** Core flow should be keyboard-operable, use readable contrast, and provide captions on generated videos.
- **Cost awareness:** The MVP should keep operating and per-video costs low, track usage by provider and project, and enforce configurable quotas and spending safeguards. Paid services are allowed when they materially improve reliability or output quality.
- **Observability:** Record generation outcomes and errors sufficient to diagnose failures without unnecessarily logging sensitive user content.

## 11. MVP success measures

Instrument these measures during MVP use; establish targets after baseline data is available.

- Project creation completion rate.
- Percentage of projects that complete AI review and reach plan approval.
- Percentage of approved plans that produce a successfully playable video.
- Median time from generation start to playable video.
- Video download rate among successfully generated projects.
- Retry and failure rate by generation stage.
- User feedback on video usefulness, clarity, and whether the visuals match the explanation.

## 12. Key risks and mitigations

| Risk | MVP mitigation |
| --- | --- |
| AI suggestions or scripts contain errors | Present review as advisory, surface uncertainty, and require user approval of the plan. |
| Generated scenes do not communicate the explanation | Keep scenes simple, show the outline before generation, and collect feedback on visual relevance. |
| Results do not fit the selected duration | Estimate duration before approval and flag scripts that are outside the target. |
| Generation is slow or fails | Use asynchronous status, preserve project state, show clear errors, and provide retry. |
| Generation costs grow unexpectedly | Limit duration and input size, apply per-user usage limits, and track cost per completed video. |
| Broad audience makes the output inconsistent | Start with a single explainer format and evaluate across the initial educator, developer, and creator use cases. |

## 13. Open decisions

These do not block the product definition, but should be decided before implementation or launch:

- Final video resolution and retention period, based on prototype quality, storage cost, and user expectations.
- Selected AI, voice, rendering, hosting, and storage providers and their current prices/quotas.
- Account deletion and data-removal behavior.
- Launch targets for success metrics once early testing establishes a baseline.

## 14. Assumptions

- **Platform and audience:** Public web application for educators, developers, and general content creators. No native mobile application is included in the MVP.
- **Input:** Typed or pasted description only. Spoken input/transcription is deferred because the MVP input was narrowed to a written description.
- **Accounts:** Users sign in with Google OAuth so they can save and revisit projects. Other sign-in methods are out of scope for the MVP.
- **Language and voices:** English only at launch; offer standard English voice options, including Indian English and American English if available from the selected provider.
- **Cost:** Optimize for the lowest practical MVP cost, not zero cost. Make variable generation costs visible and controllable, and prevent accidental usage spikes.
- **Media management:** Users may delete a generated video independently while retaining its project and editable plan.
- **Quality and resolution:** Choose output resolution and retention based on the selected implementation and cost plan.
- **Output:** Preview and MP4 download are sufficient for the MVP; publishing and sharing integrations are excluded.
- **Technology:** No specific tech stack is prescribed by this PRD.

## 15. Initial public MVP measurement approach

The MVP is intended for public use, including educators. Since there is no baseline yet, launch with instrumentation and review the first cohort before setting firm targets. Track funnel completion, successful video generation, time to completion, downloads, failures/retries, and user ratings of clarity and visual relevance. Set initial numeric targets after observing early usage and the capacity of the selected services.

## 16. Cost measurement

Record estimated and actual cost per project for AI review/planning, narration, rendering, storage, and delivery. Establish a monthly spend cap and per-user generation limit before public launch. Revisit [Pipeline and Feasibility Spike](./PIPELINE_AND_FEASIBILITY.md) for the initial pricing comparison; prices and included allowances must be rechecked before implementation and launch.

