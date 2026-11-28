# Voice evaluation kit

**Status:** Prepared; listening comparison pending. No provider request has been made from this repository.

Use the same text, speaking style, output format, and target voice locale for each candidate. Compare at least one Indian-English and one American-English voice from each provider under consideration. The canonical passages are in `apps/worker/src/narration/voiceSamples.ts`; the text below is copied for convenient listening notes. Record exact provider, model, voice ID, date, generated character count, and quoted usage cost with each sample.

## Sample passages

### Warm story delivery

> At dusk, Lumi the firefly worried that her light was too small to guide anyone home. Milo stayed beside her through the storm. When the clouds cleared, Lumi discovered that her own light had been shining all along.

### Technical pronunciation

> Binary search works on a sorted array. Compare the target with the middle value. If the target is larger, discard the left half; otherwise, keep the left half. Repeat until the value is found, or the search range is empty. The algorithm takes O of log n time.

### Numbers and punctuation

> In 2026, a list with 1,024 items can be narrowed in about 10 steps. For example: check 512, then 768, then 640. Does the target belong before or after the middle?

## Scorecard

Score each from 1 (poor) to 5 (excellent). Listen on the same headphones/device and at matched playback volume.

| Dimension | Story | Technical | Numbers | Notes |
| --- | ---: | ---: | ---: | --- |
| Naturalness and pacing |  |  |  |  |
| Indian/American accent fit |  |  |  |  |
| Coding-term pronunciation |  |  |  |  |
| Number/symbol pronunciation |  |  |  |  |
| Emotional tone and clarity |  |  |  |  |
| Listener preference |  |  |  |  |

| Candidate | Model | Voice ID / locale | Character count | Listed rate | Measured duration | Scores / decision |
| --- | --- | --- | ---: | ---: | ---: | --- |
| ElevenLabs |  |  |  |  |  |  |
| Google Cloud TTS |  |  |  |  |  |  |

## Decision gates

- Confirm commercial-use terms and data retention for the exact provider account and plan.
- Verify the exact voice is available through the API, not only in the consumer UI.
- Compare generated duration to the script estimate; use actual audio duration for scene timing.
- Recheck current model limits and pricing on the provider's official page before enabling billable calls.
- Select a provider and default voice only after listening to these samples. Until then, both remain candidates.

## Current API seam

The worker contains server-only ElevenLabs and Google Cloud TTS adapters. The ElevenLabs adapter returns validated character timing when supplied; Google Cloud's basic synthesize response does not provide alignment, so the result marks it as unavailable. Both expose safe error metadata including whether retry could duplicate charges. Neither is wired into the generation worker or called by the app. Keep the local/mock path as the default until the provider and voice are selected and spending controls are in place.

The local `voice-evaluation` worker command can generate the selected samples through ElevenLabs or Google Cloud TTS. It requires `--confirm-paid-requests`, writes results outside Git, and leaves a durable uncertainty marker if a provider call's billing result is unclear.
