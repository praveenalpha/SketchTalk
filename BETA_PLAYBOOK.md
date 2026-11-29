# SketchTalk private beta playbook

## Purpose and boundary

Run a small, invite-only evaluation before public launch. The beta measures whether educators, developers, and general creators can turn a written idea into a useful short video, and records quality, reliability, completion time, and estimated cost. It is not a public launch or a claim that staging is live.

Use the **staging** environment only. Invite 5–10 people for a two-week evaluation after staging deployment and the release gates in [RELEASE_READINESS.md](./RELEASE_READINESS.md) are satisfied. Include a mix of educators, developers explaining a coding concept, and general content creators. Do not invite minors in this beta.

## Preconditions

- Separate staging Firebase/GCP project, Firestore, service accounts, secrets, private storage, and web origin are provisioned and verified.
- Google sign-in, owner isolation, deletion/recovery, retention cleanup, alert delivery, and download all work in staging.
- Paid TTS is off until provider/voice decisions and actual rate estimates are reviewed. If the staging worker remains in `local-fake`, its silent audio is for orchestration QA only and must not be scored as narration quality.
- Set and record an explicit maximum beta spend and per-user generation cap before enabling any paid provider. Stop the beta before raising either cap.
- Publish the current privacy notice and tell invitees what is collected, how long it is retained, and how to request deletion.

## Participant flow

1. Send a personal invite with the staging URL, beta dates, support contact, privacy notice, and a short list of sample prompts.
2. Ask each participant to create one story/explainer and one technical or educational video. They can also try a puzzle or their own idea.
3. Ask them to review the description feedback, edit/approve the plan, generate, preview, download, and submit the in-app 1–5 rating/category.
4. Ask for a short debrief through the support contact. Do not ask for sensitive or confidential prompts. Do not copy their scripts into analytics or issue trackers.
5. At the end, export aggregate event and usage metrics, remove access for participants who do not opt into continued testing, and honor deletion requests.

## Scorecard

Record results by date/environment and cohort; avoid names in the shared scorecard. Use generation IDs only when an operator needs to investigate an individual failure.

| Measure | Calculation / source | Beta review |
| --- | --- | --- |
| Activation | users who create a project / invited users | Weekly |
| Funnel completion | generated and downloaded videos / projects created | Weekly |
| Render success | ready generations / accepted generation requests | Daily and weekly |
| Time to video | request accepted to artifact ready; report median and p95 | Daily and weekly |
| Estimated cost | usage ledger per completed video; separate demo and paid provider paths | Daily, compare with cap |
| Quality | rating distribution and category counts; review voluntarily shared feedback separately | Weekly |
| Reliability | retries, safe failure codes, queue age, cleanup backlog | Daily |
| User friction | short debrief themes; remove personal identifiers before sharing | Weekly |

The API writes only allowlisted event names, opaque account/project/generation identifiers, numeric/boolean measurements, a coarse feedback rating/category, and timestamps. Product events and feedback expire after 90 days and are removed sooner by project/account deletion. Do not add prompt, script, email, provider response, or free-text feedback to analytics.

## Pause conditions

Pause new invitations and paid generation immediately if any of these occurs:

- Any cross-account access, exposed private media, credential leak, or deletion request that cannot be honored.
- Paid spend reaches 80% of the approved beta ceiling, the provider rate differs materially from the reviewed estimate, or per-video cost exceeds the approved maximum.
- Two consecutive days with render success below 80%, p95 time-to-video above 20 minutes, or a growing queue/cleanup backlog that is not cleared within one business day.
- A severe accessibility barrier prevents a participant from signing in, reviewing, playing, or downloading.

Resume only after the cause is understood, corrective action is deployed to staging, and the release owner records the decision. These are conservative beta stop thresholds, not public service-level commitments.

## Closeout

Before expanding the cohort, publish a short internal summary with the cohort size, funnel counts, success rate, median/p95 completion time, estimated cost distribution, top quality categories, incidents, and outstanding defects. Decide whether to continue, revise the workflow, or stop. Do not raise quotas or spend limits just to improve a metric.
