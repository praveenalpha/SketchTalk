#!/usr/bin/env bash
set -euo pipefail

environment="${1:-}"
if [[ "$environment" != "staging" && "$environment" != "production" ]]; then
  echo "Usage: GCP_PROJECT_ID=... API_BASE_URL=... WEB_ORIGIN=... API_SERVICE_ACCOUNT=... WORKER_SERVICE_ACCOUNT=... TASK_SERVICE_ACCOUNT=... SCHEDULER_SERVICE_ACCOUNT=... API_SECRET_BINDINGS=... WORKER_SECRET_BINDINGS=... [STAGING_GENERATION_MODE=local-fake|provider] $0 <staging|production>" >&2
  exit 2
fi

required=(GCP_PROJECT_ID API_BASE_URL WEB_ORIGIN API_SERVICE_ACCOUNT WORKER_SERVICE_ACCOUNT TASK_SERVICE_ACCOUNT SCHEDULER_SERVICE_ACCOUNT API_SECRET_BINDINGS WORKER_SECRET_BINDINGS)
for name in "${required[@]}"; do
  if [[ -z "${!name:-}" ]]; then echo "Required environment variable is missing: $name" >&2; exit 2; fi
done

staging_generation_mode="${STAGING_GENERATION_MODE:-}"
if [[ "$environment" == "production" && -n "$staging_generation_mode" ]]; then
  echo "STAGING_GENERATION_MODE is only valid for a staging deployment." >&2
  exit 2
fi
if [[ -n "$staging_generation_mode" && "$staging_generation_mode" != "local-fake" && "$staging_generation_mode" != "provider" ]]; then
  echo "STAGING_GENERATION_MODE must be local-fake or provider." >&2
  exit 2
fi

root="$(cd "$(dirname "$0")/../.." && pwd)"
region="${GCP_REGION:-asia-south1}"
tag="${DEPLOY_TAG:-$(git -C "$root" rev-parse --short HEAD)}"
api_service="sketchtalk-api-${environment}"
worker_service="sketchtalk-generation-${environment}"
queue="sketchtalk-generation"
env_dir="$root/infra/environments/$environment"
api_template="${API_ENV_TEMPLATE:-$env_dir/api.env.yaml}"
worker_template="${WORKER_ENV_TEMPLATE:-$env_dir/worker.env.yaml}"
if [[ ! -f "$api_template" || ! -f "$worker_template" ]]; then
  echo "Create private api.env.yaml and worker.env.yaml from the checked-in examples; set API_ENV_TEMPLATE/WORKER_ENV_TEMPLATE if stored elsewhere." >&2
  exit 2
fi

temporary_dir="$(mktemp -d)"
trap 'rm -rf "$temporary_dir"' EXIT
worker_env="$temporary_dir/worker.env.yaml"
api_env="$temporary_dir/api.env.yaml"
sed \
  -e "s|sketchtalk-${environment}|$GCP_PROJECT_ID|g" \
  -e "s|https://${environment}-worker.example.invalid|__WORKER_URL__|g" \
  -e "s|https://worker.example.invalid|__WORKER_URL__|g" \
  -e "s|sketchtalk-tasks@${environment}.iam.gserviceaccount.com|$TASK_SERVICE_ACCOUNT|g" \
  -e "s|sketchtalk-tasks@sketchtalk-${environment}.iam.gserviceaccount.com|$TASK_SERVICE_ACCOUNT|g" \
  "$worker_template" > "$worker_env"
sed \
  -e "s|sketchtalk-${environment}|$GCP_PROJECT_ID|g" \
  -e "s|https://${environment}-worker.example.invalid|__WORKER_URL__|g" \
  -e "s|https://worker.example.invalid|__WORKER_URL__|g" \
  -e "s|https://${environment}.example.invalid|$WEB_ORIGIN|g" \
  -e "s|https://www.example.invalid|$WEB_ORIGIN|g" \
  -e "s|https://${environment}-api.example.invalid|$API_BASE_URL|g" \
  -e "s|https://api.example.invalid|$API_BASE_URL|g" \
  -e "s|sketchtalk-tasks@${environment}.iam.gserviceaccount.com|$TASK_SERVICE_ACCOUNT|g" \
  -e "s|sketchtalk-tasks@sketchtalk-${environment}.iam.gserviceaccount.com|$TASK_SERVICE_ACCOUNT|g" \
  "$api_template" > "$api_env"

if [[ -n "$staging_generation_mode" ]]; then
  sed -i.bak "s|^GENERATION_MODE:.*$|GENERATION_MODE: $staging_generation_mode|" "$api_env" "$worker_env"
  rm -f "$api_env.bak" "$worker_env.bak"
fi

if [[ "$environment" == "staging" && "$staging_generation_mode" == "provider" ]]; then
  for config in "$api_env" "$worker_env"; do
    if ! grep -Eq '^GENERATION_PAID_SERVICES_CONFIRMED: "?true"?$' "$config"; then
      echo "Provider staging requires GENERATION_PAID_SERVICES_CONFIRMED: \"true\" in both private env files." >&2
      exit 2
    fi
    if ! grep -Eq '^GENERATION_TTS_PROVIDER: (google|elevenlabs)$' "$config"; then
      echo "Provider staging requires an explicit Google or ElevenLabs provider in both private env files." >&2
      exit 2
    fi
  done
  for key in GENERATION_TTS_COST_PER_1000_CHARS_USD GENERATION_PER_USER_MONTHLY_SPEND_CAP_USD GENERATION_GLOBAL_MONTHLY_SPEND_CAP_USD GENERATION_MAX_ESTIMATED_COST_PER_VIDEO_USD; do
    if ! grep -Eq "^${key}: ['\"]?[0-9]+([.][0-9]+)?['\"]?$" "$api_env"; then
      echo "Provider staging requires a reviewed numeric $key in the API env file." >&2
      exit 2
    fi
  done
fi

registry="${region}-docker.pkg.dev/${GCP_PROJECT_ID}/sketchtalk"
api_image="${registry}/api:${tag}"
worker_image="${registry}/worker:${tag}"
gcloud services enable artifactregistry.googleapis.com run.googleapis.com cloudtasks.googleapis.com cloudscheduler.googleapis.com secretmanager.googleapis.com --project "$GCP_PROJECT_ID"
if ! gcloud artifacts repositories describe sketchtalk --location "$region" --project "$GCP_PROJECT_ID" >/dev/null 2>&1; then
  gcloud artifacts repositories create sketchtalk --repository-format docker --location "$region" --project "$GCP_PROJECT_ID" --description "SketchTalk service images"
fi
if ! gcloud tasks queues describe "$queue" --location "$region" --project "$GCP_PROJECT_ID" >/dev/null 2>&1; then
  gcloud tasks queues create "$queue" --location "$region" --project "$GCP_PROJECT_ID" --max-attempts 3 --min-backoff 10s --max-backoff 300s --max-doublings 5 --max-concurrent-dispatches 4
fi

gcloud auth configure-docker "${region}-docker.pkg.dev" --quiet
docker build --platform linux/amd64 -f "$root/Dockerfile.worker" -t "$worker_image" "$root"
docker build --platform linux/amd64 -f "$root/Dockerfile.api" -t "$api_image" "$root"
docker push "$worker_image"
docker push "$api_image"

gcloud run deploy "$worker_service" --image "$worker_image" --region "$region" --project "$GCP_PROJECT_ID" \
  --service-account "$WORKER_SERVICE_ACCOUNT" --no-allow-unauthenticated --memory 4Gi --cpu 4 --concurrency 1 --max 3 --timeout 3600 \
  --env-vars-file "$worker_env" --set-secrets "$WORKER_SECRET_BINDINGS" --labels "app=sketchtalk,environment=$environment" --quiet
worker_url="$(gcloud run services describe "$worker_service" --region "$region" --project "$GCP_PROJECT_ID" --format='value(status.url)')"
if [[ -z "$worker_url" ]]; then echo "Cloud Run did not return a generation worker URL." >&2; exit 1; fi
sed -i.bak "s|__WORKER_URL__|$worker_url|g" "$api_env" "$worker_env"
rm -f "$api_env.bak" "$worker_env.bak"
gcloud run services update "$worker_service" --region "$region" --project "$GCP_PROJECT_ID" --update-env-vars "GENERATION_WORKER_AUDIENCE=$worker_url" --quiet

gcloud run deploy "$api_service" --image "$api_image" --region "$region" --project "$GCP_PROJECT_ID" \
  --service-account "$API_SERVICE_ACCOUNT" --allow-unauthenticated --memory 1Gi --cpu 1 --concurrency 80 --max 3 --timeout 300 \
  --env-vars-file "$api_env" --set-secrets "$API_SECRET_BINDINGS" --labels "app=sketchtalk,environment=$environment" --quiet

deploy_job() {
  local name="$1" image="$2" args="$3" service_account="$4" env_file="$5" secrets="$6" memory="$7" cpu="$8"
  gcloud run jobs deploy "$name" --image "$image" --region "$region" --project "$GCP_PROJECT_ID" \
    --service-account "$service_account" --command node --args "$args" --tasks 1 --max-retries 0 --task-timeout 3600s \
    --memory "$memory" --cpu "$cpu" --env-vars-file "$env_file" --set-secrets "$secrets" \
    --labels "app=sketchtalk,environment=$environment" --quiet
}
deploy_job "sketchtalk-outbox-${environment}" "$api_image" apps/api/dist/generations/dispatchPendingGenerations.js "$API_SERVICE_ACCOUNT" "$api_env" "$API_SECRET_BINDINGS" 1Gi 1
deploy_job "sketchtalk-media-cleanup-${environment}" "$worker_image" apps/worker/dist/cleanupMediaArtifacts.js "$WORKER_SERVICE_ACCOUNT" "$worker_env" "$WORKER_SECRET_BINDINGS" 2Gi 2
deploy_job "sketchtalk-project-cleanup-${environment}" "$worker_image" apps/worker/dist/cleanupProjectData.js "$WORKER_SERVICE_ACCOUNT" "$worker_env" "$WORKER_SECRET_BINDINGS" 2Gi 2
deploy_job "sketchtalk-account-cleanup-${environment}" "$worker_image" apps/worker/dist/cleanupAccountData.js "$WORKER_SERVICE_ACCOUNT" "$worker_env" "$WORKER_SECRET_BINDINGS" 2Gi 2

for schedule in "outbox|* * * * *" "media-cleanup|17 * * * *" "project-cleanup|37 * * * *" "account-cleanup|47 * * * *"; do
  name="${schedule%%|*}"
  cron="${schedule#*|}"
  job="sketchtalk-${name}-${environment}"
  uri="https://run.googleapis.com/v2/projects/${GCP_PROJECT_ID}/locations/${region}/jobs/${job}:run"
  scheduler_name="sketchtalk-${name}-${environment}"
  if gcloud scheduler jobs describe "$scheduler_name" --location "$region" --project "$GCP_PROJECT_ID" >/dev/null 2>&1; then
    gcloud scheduler jobs update http "$scheduler_name" --location "$region" --project "$GCP_PROJECT_ID" --schedule "$cron" --uri "$uri" --http-method POST --oauth-service-account-email "$SCHEDULER_SERVICE_ACCOUNT" --message-body '{}' --time-zone UTC
  else
    gcloud scheduler jobs create http "$scheduler_name" --location "$region" --project "$GCP_PROJECT_ID" --schedule "$cron" --uri "$uri" --http-method POST --oauth-service-account-email "$SCHEDULER_SERVICE_ACCOUNT" --message-body '{}' --time-zone UTC
  fi
done

api_url="$(gcloud run services describe "$api_service" --region "$region" --project "$GCP_PROJECT_ID" --format='value(status.url)')"
echo "SketchTalk $environment services and scheduled jobs deployed."
echo "API URL: $api_url"
echo "Generation worker URL (private): $worker_url"
echo "Set Cloudflare Pages VITE_API_BASE_URL=${api_url}/v1 and Firebase web config for $environment."
echo "Ensure SCHEDULER_SERVICE_ACCOUNT has roles/run.invoker on the four jobs and service identities have least-privilege Firestore, Cloud Tasks, TTS, R2, and Secret Manager access."
