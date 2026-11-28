# Sample generation: Two Little Sparks

**Goal:** Validate the proposed brief → review → script/scene outline → narration + animation → downloadable video flow with a small animated love story.

## User brief

Create a gentle, short animated love story about two fireflies who meet in a night garden, help each other through a storm, and choose to light the garden together.

## Review notes (prototype, manually prepared)

- The brief has a clear main pair, setting, challenge, and warm ending.
- The storm creates a simple visual turning point.
- The story is suitable for a short narrated animation.
- Accuracy concerns are not relevant to this fictional story.

This sample's review notes and script are hand-authored to validate the product flow. No generative AI API was connected for this prototype.

## Approved narration

In a garden that woke only at night, Lumi's light flickered whenever she felt shy. One evening she met Milo, a firefly whose glow danced like a little lantern. Together they followed a silver stream through the grass. Then a sudden wind scattered the stars, and Lumi's light went out. Milo stayed beside her and shared his glow. Slowly, Lumi shone again, brighter than before. From then on, the two little sparks lit the garden together.

## Scene outline

| Time | Narration beat | Visual |
| --- | --- | --- |
| 0–5 s | A garden wakes at night; Lumi is shy | Moonlit garden, title, one small firefly glows on the left |
| 5–10 s | Lumi meets Milo | Second firefly enters; they notice each other and glow warmly |
| 10–15 s | They follow the silver stream | Fireflies float side by side above a winding stream |
| 15–20 s | A sudden wind scatters the stars | Clouds and wind cross the garden; sparkles drift away |
| 20–25 s | Lumi's light goes out; Milo shares his glow | Lumi dims; Milo moves close and brightens; a heart-shaped glimmer appears |
| 25–30 s | They light the garden together | Both glow bright under the stars; closing title appears |

## Generation settings

- Format: 1280 × 720, 16:9, 24 fps, 30 seconds
- Spoken voiceover: not embedded; the approved narration draft is displayed beside the preview, and captions appear in the video
- Audio bed: soft chime notes synthesized in the browser with Web Audio
- Visuals: procedural vector animation drawn on an HTML canvas
- Encoding: browser `MediaRecorder`; MP4 was supported in this environment
- No external API credentials or paid services used

## Rendered artifact

- File: [`two-little-sparks.mp4`](./two-little-sparks.mp4)
- Detected container: MP4
- Duration: approximately 29.35 seconds
- File size: 5.3 MB
- Audio track: AAC chime bed; not narration

## Review questions for the product flow

1. Does the brief review feel useful, or does this story need more user control before the script is drafted?
2. Does the narration sound natural and fit the visual timing?
3. Do the scenes communicate the emotional beat clearly with simple animation?
4. Is 30 seconds a good length, or should the MVP target 60 seconds by default?
5. Does the final MP4 feel downloadable and reusable enough for the intended audience?

## Prototype limitations

- This validates a sample pipeline and output, not the AI review/planning quality or cloud generation architecture.
- The MP4 has no spoken narration. The narration draft is visible beside the preview and reflected in captions. Add a cloud or locally generated TTS asset to validate the voiceover stage.
- Animation is intentionally simple and hand-coded; it is not yet generated from an AI-created structured scene plan.
- Re-rendering requires the included Swift source on macOS.
