#!/usr/bin/env bash
# Deploys the engine's HTTP service to an environment's Google Cloud project (region europe-west1) and
# keeps its tick: Cloud Scheduler calling /cron every five minutes. Each run deploys the current commit.
#
#   bash scripts/deploy-engine.sh beta   # or prod
#
# The project must be set up first (scripts/setup-env.sh). Runs on a laptop (gcloud signed in as
# ghostaff.ai@gmail.com, docker) and in CI (signed in as the project's deployer).
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/env.sh "${1:-}"

SA="engine@$P.iam.gserviceaccount.com"
SCHEDULER_SA="scheduler@$P.iam.gserviceaccount.com"
RUNNER_SA="runner@$P.iam.gserviceaccount.com"
REGISTRY="$R-docker.pkg.dev"
IMAGE="$REGISTRY/$P/engine/engine:$(git rev-parse --short HEAD)"

ENV_VARS="SUPABASE_URL=$SUPABASE_URL,GCP_PROJECT=$P,SECRETS_LOCATION=$R,ENGINE_SERVICE_ACCOUNT=$SA,ENGINE_PUBLIC_URL=$ENGINE_URL,CRON_CALLERS=$SCHEDULER_SA,RUNNER_IDENTITY=$RUNNER_SA,TENANTS_PROJECT=$TENANTS_P"
SECRETS="SUPABASE_SERVICE_ROLE_KEY=SUPABASE_SERVICE_ROLE_KEY:latest"
# The web addresses of the app a provider's sign-in may send the person back to (one origin:
# --set-env-vars splits on commas). The phones' own scheme needs none.
if [ -n "$EMULATORS_P" ]; then ENV_VARS="$ENV_VARS,EMULATORS_PROJECT=$EMULATORS_P"; fi
if [ -n "$LESSON_REVIEWS" ]; then ENV_VARS="$ENV_VARS,LESSON_REVIEWS=$LESSON_REVIEWS"; fi
if [ -n "$WORDS_EXPIRE_AGENTS" ]; then ENV_VARS="$ENV_VARS,WORDS_EXPIRE_AGENTS=$WORDS_EXPIRE_AGENTS"; fi
if [ -n "$LEADS_ORG" ]; then ENV_VARS="$ENV_VARS,LEADS_ORG=$LEADS_ORG"; fi
if [ -n "$REPORTS_ORG" ]; then ENV_VARS="$ENV_VARS,REPORTS_ORG=$REPORTS_ORG"; fi
if [ -n "$USAGE_DATASET" ]; then ENV_VARS="$ENV_VARS,USAGE_DATASET=$USAGE_DATASET"; fi
if [ -n "$CLOSINGS_BUCKET" ]; then ENV_VARS="$ENV_VARS,CLOSINGS_BUCKET=$CLOSINGS_BUCKET"; fi
if [ -n "$HARNESS_TRIAL_AGENTS" ]; then ENV_VARS="$ENV_VARS,HARNESS_TRIAL_AGENTS=$HARNESS_TRIAL_AGENTS"; fi
if [ -n "$HARNESS_WEB_AGENTS" ]; then ENV_VARS="$ENV_VARS,HARNESS_WEB_AGENTS=$HARNESS_WEB_AGENTS"; fi
if [ -n "$HARNESS_TRIAL_RUNS" ]; then ENV_VARS="$ENV_VARS,HARNESS_TRIAL_RUNS=$HARNESS_TRIAL_RUNS"; fi
if [ -n "$APP_RETURN_ORIGINS" ]; then ENV_VARS="$ENV_VARS,APP_RETURN_ORIGINS=$APP_RETURN_ORIGINS"; fi

# Whether this project's secret has an enabled version. gcloud's list is read whole: under pipefail, a reader that
# stops early (grep -q) breaks gcloud's pipe and the check fails though the secret is there.
has_enabled_version() { # secret-name
  local versions
  versions=$(gcloud secrets versions list "$1" --project "$P" --filter 'state=ENABLED' --format 'value(name)' 2>/dev/null) || return 1
  [ -n "$versions" ]
}

# The browser's live view (the engine's /runs/:id/handoffs routes) turns on when the public anon key is in
# scripts/env.sh and the project's JWT secret, which signs the relay's token, is in Secret Manager
# (SUPABASE_JWT_SECRET: the project's Settings, API, JWT Secret). The engine needs both; it takes none alone.
if [ -n "$SUPABASE_ANON_KEY" ] && has_enabled_version SUPABASE_JWT_SECRET; then
  ENV_VARS="$ENV_VARS,SUPABASE_ANON_KEY=$SUPABASE_ANON_KEY"
  SECRETS="$SECRETS,SUPABASE_JWT_SECRET=SUPABASE_JWT_SECRET:latest"
else
  echo "== Browser live view off: no SUPABASE_ANON_KEY in scripts/env.sh or no SUPABASE_JWT_SECRET in $P"
fi

# A connector turns on when its app's id is in scripts/env.sh and its secret is in this project.
connector() { # name id-variable id secret-variable secret-name
  if [ -n "$3" ] && gcloud secrets describe "$5" --project "$P" >/dev/null 2>&1; then
    ENV_VARS="$ENV_VARS,$2=$3"
    SECRETS="$SECRETS,$4=$5:latest"
  else
    echo "== $1 off: no id in scripts/env.sh or no secret $5 in $P"
  fi
}
connector Google GOOGLE_OAUTH_CLIENT_ID "$GOOGLE_CONNECTORS_CLIENT_ID" GOOGLE_OAUTH_CLIENT_SECRET google-oauth-connectors-secret
connector Instagram INSTAGRAM_APP_ID "$INSTAGRAM_APP_ID" INSTAGRAM_APP_SECRET instagram-app-secret
connector TikTok TIKTOK_CLIENT_KEY "$TIKTOK_CLIENT_KEY" TIKTOK_CLIENT_SECRET tiktok-client-secret
connector "Record (GitHub App)" GITHUB_APP_ID "$GITHUB_APP_ID" GITHUB_APP_KEY github-app-registro-key
# Push notifications: the Firebase project for Android, the APNs key (scripts/apns-key.mjs) for iPhones.
connector Push FIREBASE_PROJECT "$FIREBASE_PROJECT" APNS_AUTH_KEY apns-auth-key

# Ghostaff's WhatsApp number and Instagram account (whatsapp-instagram-channels.md): each on when its ids
# are in scripts/env.sh and its three secrets are in this project (scripts/engine-secret.sh). The Meta
# app's secret is the two channels' one.
meta_channel() { # name "VAR=value …" "VAR=secret …"
  local name=$1 ids=$2 secrets=$3 pair
  for pair in $ids; do
    [ -n "${pair#*=}" ] || { echo "== $name off: no ${pair%%=*} in scripts/env.sh"; return 0; }
  done
  for pair in $secrets; do
    gcloud secrets describe "${pair#*=}" --project "$P" >/dev/null 2>&1 || { echo "== $name off: no ${pair#*=} in $P"; return 0; }
  done
  for pair in $ids; do ENV_VARS="$ENV_VARS,$pair"; done
  for pair in $secrets; do
    case ",$SECRETS," in *",${pair%%=*}="*) ;; *) SECRETS="$SECRETS,${pair%%=*}=${pair#*=}:latest" ;; esac
  done
}
meta_channel WhatsApp "WHATSAPP_PHONE_NUMBER_ID=$WHATSAPP_PHONE_NUMBER_ID WHATSAPP_NUMBER=$WHATSAPP_NUMBER" \
  "META_APP_SECRET=meta-app-secret WHATSAPP_TOKEN=whatsapp-token WHATSAPP_VERIFY_TOKEN=whatsapp-verify-token"
meta_channel Instagram "INSTAGRAM_ACCOUNT_ID=$INSTAGRAM_ACCOUNT_ID INSTAGRAM_USERNAME=$INSTAGRAM_USERNAME" \
  "META_APP_SECRET=meta-app-secret INSTAGRAM_CHANNEL_TOKEN=instagram-channel-token INSTAGRAM_VERIFY_TOKEN=instagram-verify-token"

# A push to a record syncs its organisation at once (apps/engine/src/recordPush.ts): the host signs with
# RECORD_WEBHOOK_SECRET (scripts/setup-env.sh), and the sync runs from the queue below. Without the secret, the tick
# alone syncs.
SYNC_QUEUE=record-sync
ENV_VARS="$ENV_VARS,RECORD_SYNC_QUEUE=projects/$P/locations/$R/queues/$SYNC_QUEUE"
if has_enabled_version RECORD_WEBHOOK_SECRET; then
  SECRETS="$SECRETS,RECORD_WEBHOOK_SECRET=RECORD_WEBHOOK_SECRET:latest"
else
  echo "== Pushes to records off: no RECORD_WEBHOOK_SECRET in $P (scripts/setup-env.sh)"
fi

# Our record store (scripts/setup-record-store.sh): when its address and its admin's token exist, the engine
# reaches Forgejo over the VPC. Only private ranges go through it; everything else leaves as before.
NETWORK_FLAGS=()
RECORD_STORE_IP=$(gcloud compute addresses describe record-store --region "$R" --project "$P" --format 'value(address)' 2>/dev/null || true)
if [ -n "$RECORD_STORE_IP" ] && has_enabled_version FORGEJO_ADMIN_TOKEN; then
  ENV_VARS="$ENV_VARS,FORGEJO_URL=http://$RECORD_STORE_IP:3000"
  SECRETS="$SECRETS,FORGEJO_ADMIN_TOKEN=FORGEJO_ADMIN_TOKEN:latest"
  NETWORK_FLAGS=(--network default --subnet default --vpc-egress private-ranges-only)
else
  echo "== Record store off: no address record-store or no FORGEJO_ADMIN_TOKEN in $P"
fi

echo "== The queue of records' syncs, which also wake the agents whose decisions were answered (a turn each): a few at once, retried for a few minutes; the tick catches the rest"
if gcloud tasks queues describe "$SYNC_QUEUE" --location "$R" --project "$P" >/dev/null 2>&1; then VERB=update; else VERB=create; fi
gcloud tasks queues "$VERB" "$SYNC_QUEUE" --location "$R" --project "$P" \
  --max-concurrent-dispatches 10 --max-attempts 5 --min-backoff 10s --max-backoff 300s >/dev/null

echo "== Build and push $IMAGE"
# Cloud Run runs amd64: built for it even on an Apple Silicon Mac (emulated, slower).
docker build --platform linux/amd64 -f apps/engine/Dockerfile -t "$IMAGE" .
gcloud auth print-access-token | docker login -u oauth2accesstoken --password-stdin "https://$REGISTRY"
docker push "$IMAGE"
docker logout "https://$REGISTRY" >/dev/null # the token was only for this push

echo "== Deploy to $P"
# Public URL on purpose: the app calls it, and every call but /health and /ready needs a Supabase sign-in token,
# checked by the engine itself. A 15-minute timeout: a Claude subscription's sign-in is one WebSocket
# of up to 10 minutes. 2 GiB: the engine runs Claude Code processes (a few hundred MB each, at most
# ENGINE_CLAUDE_SLOTS at once, 4 by default). Session affinity: a phone drops the sign-in's socket
# while the person signs in at Anthropic, and its reconnect must reach the instance that holds it.
#
# The new revision takes no traffic until its /ready answers (the database and the vault, with its own
# credentials): it gets a tag of its own, whose address reaches only it, and a revision that is not ready
# leaves the users on the one before. Cloud Run refuses --no-traffic when it creates the service: the very
# first deploy has nobody to protect, and is checked after it takes the traffic.
TAG="c$(git rev-parse --short HEAD)"
# A list, not a describe: a describe that fails for any other reason (a permission, the network) would
# pass for «no service» and send the users to an unchecked revision. A list that fails stops the deploy.
EXISTING=$(gcloud run services list --project "$P" --region "$R" --filter 'metadata.name=engine' --format 'value(metadata.name)')
if [ -n "$EXISTING" ]; then
  CANARY=(--no-traffic --tag "$TAG")
else
  CANARY=()
  echo "== First deploy: the service is created with the traffic"
fi
gcloud run deploy engine --project "$P" --region "$R" --image "$IMAGE" \
  --service-account "$SA" --allow-unauthenticated --min-instances 0 --max-instances 3 \
  --timeout 900 --memory 2Gi --session-affinity \
  ${CANARY[@]+"${CANARY[@]}"} \
  ${NETWORK_FLAGS[@]+"${NETWORK_FLAGS[@]}"} \
  --set-env-vars "$ENV_VARS" \
  --set-secrets "$SECRETS"

# Polls a URL's /ready: a new revision starts cold (min-instances 0), so it gets a couple of minutes.
ready() {
  local i
  for i in $(seq 1 "${READY_TRIES:-12}"); do
    if curl -fsS --max-time 20 "$1/ready"; then echo; return 0; fi
    echo " (try $i: $1/ready not ready yet)"
    sleep "${READY_WAIT:-10}"
  done
  return 1
}

if [ ${#CANARY[@]} -gt 0 ]; then
  CANARY_URL=$(gcloud run services describe engine --project "$P" --region "$R" --format json |
    jq -r --arg t "$TAG" '.status.traffic[] | select(.tag == $t) | .url')
  [ -n "$CANARY_URL" ] || { echo "::error::no address for tag $TAG; the users stay on the revision before" >&2; exit 1; }
  echo "== Check the new revision at $CANARY_URL"
  if ! ready "$CANARY_URL"; then
    echo "::error::the new revision is not ready; the users stay on the revision before. It stays at $CANARY_URL to look at." >&2
    exit 1
  fi
  echo "== Move the traffic to it"
  # Its tag goes with it: tags pile up otherwise, one per deploy.
  gcloud run services update-traffic engine --project "$P" --region "$R" --to-latest --remove-tags "$TAG" >/dev/null
fi

echo "== Tag the image in use, which the cleanup never deletes (scripts/setup-image-cleanup.sh)"
gcloud artifacts docker tags add "$IMAGE" "${IMAGE%:*}:live" --project "$P" --quiet

echo "== The tick: Cloud Scheduler calls /cron every five minutes"
if gcloud scheduler jobs describe tick --location "$R" --project "$P" >/dev/null 2>&1; then VERB=update; else VERB=create; fi
gcloud scheduler jobs "$VERB" http tick --location "$R" --project "$P" \
  --schedule "*/5 * * * *" --time-zone "Europe/Madrid" --http-method POST --uri "$ENGINE_URL/cron" \
  --oidc-service-account-email "$SCHEDULER_SA" --oidc-token-audience "$ENGINE_URL" \
  --attempt-deadline 300s >/dev/null

ready "$ENGINE_URL" || { echo "::error::$ENGINE_URL/ready does not answer after the deploy" >&2; exit 1; }
echo "Engine ($GHOSTAFF_ENV) at $ENGINE_URL"
