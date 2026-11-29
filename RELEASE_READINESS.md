# SketchTalk release readiness review

This checklist is the review record for staging and public launch. A checked code item means the repository has an implementation; it does not imply the corresponding cloud environment was provisioned or runtime-verified.

## Current review state

- **Repository preparation:** complete for container builds, isolated environment templates, deployment scripts, funnel events, beta process, and release checklist.
- **Staging deployment:** pending real Firebase/GCP projects, domains, secrets, IAM, storage credentials, and operator execution.
- **Private beta:** pending staging sign-off and invited participants.
- **Public production launch:** not approved. Phase 5 voice/renderer evidence and actual production deployment remain outstanding.

## Staging gate

- [ ] Dedicated staging Firebase and Google Cloud project; no production identity, Firestore, storage, secrets, or service account is reused.
- [ ] Firestore is in `asia-south1`; rules, composite indexes, and 90-day TTL policies are deployed and verified.
- [ ] Google sign-in authorized domains and the staging web/API CORS origin are configured.
- [ ] Private staging object bucket and signing secret are unique; media cannot be read anonymously.
- [ ] API, private worker, Cloud Tasks, scheduled outbox/cleanup jobs, and least-privilege IAM are deployed.
- [ ] Structured error, queue, generation, cleanup, and spend alerts reach a monitored notification channel.
- [ ] Project/account deletion, 30-day recovery, media expiry, and account-data deletion are exercised in staging.
- [ ] Typecheck/build, API/emulator QA, worker flow, browser interaction, download/range playback, and accessibility review are signed off.

## Product and privacy gate

- [x] Privacy page describes account-linked, content-free product events and coarse feedback; 90-day analytics/feedback retention.
- [x] Feedback accepts only a 1–5 rating and allowlisted category; no free-text prompt/script data is collected by funnel instrumentation.
- [x] Product events and feedback are deleted with the owner account or project and have Firestore TTL configuration.
- [ ] Privacy and terms copy reviewed by the release owner for actual provider, storage, support, and legal contact details.
- [ ] Accessibility review covers keyboard operation, visible focus, screen-reader labels/status updates, reduced motion, and caption controls.
- [ ] Public quotas, paid-provider settings, retention disclosures, support route, and incident/deletion contact are set and match the deployed behavior.

## Beta gate

- [ ] Voice/provider and renderer feasibility decisions reviewed; production mode does not use unmeasured placeholders.
- [ ] Spend ceiling and per-user limits approved; alert thresholds and a way to disable paid generation are tested.
- [ ] Private beta runs under [BETA_PLAYBOOK.md](./BETA_PLAYBOOK.md) and results are recorded before expanding access.
- [ ] Beta issues are triaged; no open P0/P1 privacy, account isolation, media access, data deletion, or billing issue.

## Production gate

- [ ] Separate production Firebase/GCP project, service identities, secrets, private bucket, API origin, Pages project, and alert destinations.
- [ ] Firestore indexes/TTL, Auth domains, Cloud Tasks/Scheduler, Cloud Run services/jobs, IAM, and storage lifecycle are verified from production configuration.
- [ ] Production TTS and any AI provider are explicitly acknowledged only after prices, quotas, terms, and budget caps are reviewed.
- [ ] Backup/recovery and deployment rollback steps have been exercised; release owner and support operator are assigned.
- [ ] Browser smoke checks, accessibility review, generation/download, deletion, retention, and monitoring are signed off.
- [ ] Release owner records date, commit, environment, approved limits, beta summary, and rollback decision.

## Rollback and incident response

1. Disable new generation first by setting the generation mode/provider acknowledgement off; keep project access and already-created private artifacts available where safe.
2. Roll back the Pages deployment or Cloud Run revision to the last known good release.
3. Revoke compromised provider/storage credentials and rotate signing secrets if exposure is suspected; never paste credentials into issue reports.
4. Preserve only the minimum opaque request/generation IDs and safe error codes needed to investigate. Do not export prompts or scripts into logs.
5. If a privacy or deletion incident occurred, pause beta, notify the release owner, identify affected accounts, and follow the approved user-notification process.
6. Resume only after the cause, data impact, fix, and verification are documented.
