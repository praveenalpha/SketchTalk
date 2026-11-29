# Deployment layout and runbook

## Selected hosting layout

- **Static web app:** Cloudflare Pages with Git integration. Use a separate Pages project for staging and production. Root directory is the repository root, build command is `npm ci && npm run build --workspace @sketchtalk/web`, output directory is `apps/web/dist`. The app is Vite static output with an SPA fallback in `apps/web/public/_redirects`.
- **API, private generation worker, and one-shot cleanup/dispatch jobs:** Google Cloud Run in `asia-south1` (Mumbai), matching the chosen Firestore region. The existing architecture uses Cloud Tasks to call the private worker. Cloud Tasks supports `asia-south1`.
- **Identity and application records:** separate Firebase projects for staging and production; separate Google Cloud projects are recommended to isolate IAM and billing too. Each Firestore database gets the selected Mumbai region, published rules, deployed indexes, and OAuth domains for its own web environment.
- **Private generated files:** one private R2 bucket per environment, with separate credentials. Do not share buckets or signing secrets between staging and production.

Cloudflare Pages supports a monorepo root/build directory and build-time environment variables; its production and preview variables are configured in the Pages dashboard. Cloud Run deploys container images and can read secrets from Secret Manager. Cloud Tasks lists `asia-south1` as Mumbai. See [Cloudflare Pages monorepos](https://developers.cloudflare.com/pages/configuration/monorepos/), [Cloudflare build configuration](https://developers.cloudflare.com/pages/configuration/build-configuration/), [Cloud Run deploy](https://docs.cloud.google.com/run/docs/deploying), [Cloud Run secrets](https://docs.cloud.google.com/run/docs/configuring/services/secrets), and [Cloud Tasks locations](https://docs.cloud.google.com/tasks/docs/locations).

Cloud Monitoring alert policies are managed separately by Terraform in [`infra/monitoring`](../monitoring/README.md). Create a notification channel per environment, apply the policies, and send a test notification before beta. Log-match alert conditions are supported by [Cloud Monitoring alert policies](https://docs.cloud.google.com/monitoring/api/ref_v3/rest/v3/projects.alertPolicies).

## Environment isolation checklist

Create `sketchtalk-staging` and `sketchtalk-production` as distinct Google Cloud/Firebase projects. Each environment must have its own:

- Firebase Authentication Google provider and authorized web domains.
- Firestore database, Mumbai location, rules, and composite/TTL indexes.
- Cloud Tasks queue, Cloud Run services/jobs, Artifact Registry images, Scheduler jobs, and runtime service accounts.
- Secret Manager versions and alert policies.
- R2 private bucket, access keys, media signing secret, and retention policy.
- Cloudflare Pages project variables and API CORS allowlist.

The staging examples intentionally default to mock AI and `GENERATION_MODE=local-fake`. This validates orchestration, local-fake output, media upload/playback/download, deletion, and scheduled jobs; **it does not validate real TTS or provider-backed rendering behavior**. The deploy script exposes `STAGING_GENERATION_MODE=local-fake|provider`, which sets the mode in both API and worker. Provider mode fails closed unless both private env files explicitly acknowledge paid services and choose a supported TTS provider; it also requires reviewed numeric cost/rate caps in the API env. Before using it, configure provider credentials/service identity, staging quotas and budget alerts, and accept that a live run can incur charges. Do not enable provider mode until the voice/renderer feasibility and provider terms are reviewed. Production generation remains gated by its own acknowledgement and spend policy.

Copy `api.env.example` and `worker.env.example` in the selected environment directory to ignored `api.env.yaml` and `worker.env.yaml`; replace invalid sample domains and project IDs. Add actual Firebase web values in Cloudflare Pages environment variables using the matching `web.env.example`. Never commit those private YAML files or credentials. `infra/deploy/deploy-cloud-run.sh staging` (or `production`) builds both containers, creates the artifact repository/Cloud Tasks queue if needed, deploys the public API and private worker, deploys four one-shot Cloud Run Jobs, and schedules the outbox every minute plus cleanup hourly. The script requires `gcloud`, Docker, project billing/API enablement, the IAM identities below, secret bindings, real API/web domains, and the configured per-env YAML files. It does not create Firebase projects/databases, R2 buckets, DNS/custom domains, Secret Manager values, or IAM grants.

Required shell variables:

```sh
GCP_PROJECT_ID=your-isolated-project-id
GCP_REGION=asia-south1
API_BASE_URL=https://your-api-hostname
WEB_ORIGIN=https://your-web-hostname
API_SERVICE_ACCOUNT=sketchtalk-api@your-project.iam.gserviceaccount.com
WORKER_SERVICE_ACCOUNT=sketchtalk-worker@your-project.iam.gserviceaccount.com
TASK_SERVICE_ACCOUNT=sketchtalk-tasks@your-project.iam.gserviceaccount.com
SCHEDULER_SERVICE_ACCOUNT=sketchtalk-scheduler@your-project.iam.gserviceaccount.com
API_SECRET_BINDINGS=GENERATION_MEDIA_SIGNING_SECRET=media-signing:latest,R2_ENDPOINT=r2-endpoint:latest,R2_ACCESS_KEY_ID=r2-access-key:latest,R2_SECRET_ACCESS_KEY=r2-secret-key:latest
WORKER_SECRET_BINDINGS=R2_ENDPOINT=r2-endpoint:latest,R2_ACCESS_KEY_ID=r2-access-key:latest,R2_SECRET_ACCESS_KEY=r2-secret-key:latest
```

Provision service accounts with least privilege before deployment. API identity needs Firestore access, Cloud Tasks enqueue permission, and access only to its Secret Manager secrets. Worker identity needs Firestore, private R2 secrets, and Google Cloud TTS permission only when approved/enabled. The task service account needs `roles/run.invoker` on the worker, and Cloud Tasks must be allowed to mint its OIDC identity. Scheduler identity needs `roles/run.invoker` on the four cleanup/dispatch jobs. Grant deployer `iam.serviceAccounts.actAs`. Do not download or commit service-account key files; use ADC locally and attached service identities in Cloud Run. Cloud Run recommends Secret Manager for service secrets.

## Rollout order

1. Build and review the change with the CI workflow; create separate GCP/Firebase projects and enable billing only after budgets/alerts are configured.
2. Create Firestore in `asia-south1`, configure Google sign-in, publish `infra/firebase/firestore.rules`, and deploy `infra/firebase/firestore.indexes.json` to each project. TTL fields require Firestore TTL support to be enabled; the checked-in index manifest declares 90-day product event/feedback expiration.
3. Create private staging/production R2 buckets and distinct secrets, runtime service accounts, Cloud Tasks/Scheduler IAM, and Cloudflare Pages projects.
4. Configure the Pages build command/output and environment-specific `VITE_*` values. Pages branch configuration: `staging` branch is preview/staging; `main` is production. Do not send production Firebase credentials to preview deployments.
5. Run `infra/deploy/deploy-cloud-run.sh staging`, verify API/worker health, Firebase sign-in, private task authorization, queue drains, local-fake media playback/download, cleanup jobs, and alert delivery. Record that these checks do not verify live TTS.
6. If provider behavior must be qualified, review costs/terms and the renderer/voice evidence, configure the private staging API/worker env files with acknowledgement, provider, and approved caps, then redeploy with `STAGING_GENERATION_MODE=provider`. Run a bounded paid smoke check and record actual spend. Otherwise keep local fake mode and treat real-provider validation as open.
7. Run the staging QA checklist in [BETA_PLAYBOOK.md](../../BETA_PLAYBOOK.md). Keep production paid generation disabled until the provider path, budget, and launch gates are approved.
8. Deploy production only after [RELEASE_READINESS.md](../../RELEASE_READINESS.md) has no open P0/P1 items, approved legal/privacy copy, verified paid spend caps, and tested restore/recovery steps. Then run the same command with `production` and require an explicit GitHub/cloud release approval.

The deployment script pushes containers and creates/updates Cloud resources. It is intentionally not run from this workspace without the separate project IDs, domains, Secret Manager values, initialized Firebase projects, and user-controlled billing/IAM setup.
