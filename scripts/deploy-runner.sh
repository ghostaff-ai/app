#!/usr/bin/env bash
# Deploys Ghostaff's agent runner (apps/runner) to an environment's Google Cloud project: the Cloud Run
# jobs in europe-west1 that the engine starts once per agent run, one per size, `agent-runner` and
# `agent-runner-large` (docs/plans/ongoing/ordago-agents-in-ghostaff.md, «Our runner»). Each run leaves
# both on the current commit's image. When nothing the image is made of changed, it builds nothing and leaves
# the jobs' image alone: Cloud Run imports a job's image again after each new one, and the next run waits for it.
#
#   bash scripts/deploy-runner.sh beta   # or prod
#
# The project must be set up first (scripts/setup-env.sh), which makes the runner's account (with no
# roles: it proves who it is to the engine with its ID token, and everything it touches the engine
# hands it per run). Runs on a laptop and in CI, like scripts/deploy-engine.sh.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/env.sh "${1:-}"

RUNNER_SA="runner@$P.iam.gserviceaccount.com"
# The engine starts the jobs, with each run's id and nonce, and its agent's timeout, as overrides.
ENGINE_SA="engine@$P.iam.gserviceaccount.com"
REGISTRY="$R-docker.pkg.dev"

# Our record store (scripts/setup-record-store.sh) is on the VPC: runs clone from it there. Only private ranges
# go through the VPC; GitHub, Anthropic and the web are reached as before.
NETWORK_FLAGS=()
if gcloud compute addresses describe record-store --region "$R" --project "$P" >/dev/null 2>&1; then
  NETWORK_FLAGS=(--network default --subnet default --vpc-egress private-ranges-only)
fi

# What the image and the jobs are made of: every path the Dockerfile copies, and this script, which holds the jobs'
# settings; less what the Dockerfile's .dockerignore leaves out. A COPY missing here would ship stale code:
# deploy-runner.test.sh fails on it.
IGNORE=apps/runner/Dockerfile.dockerignore
INPUTS=(
  package.json pnpm-lock.yaml pnpm-workspace.yaml packages/shared packages/harness apps/runner/Dockerfile "$IGNORE"
  apps/runner/package.json apps/runner/src apps/runner/managed-settings.json apps/runner/skills scripts/deploy-runner.sh
)
while read -r pattern; do
  case "$pattern" in
    '' | '#'*) ;;
    '!'*) echo "::error::$IGNORE: '$pattern' would bring back files this script does not count" >&2; exit 1 ;;
    *) INPUTS+=(":(exclude,glob)$pattern" ":(exclude,glob)$pattern/**") ;;
  esac
done <"$IGNORE"
# docker copies the folder and the tag names the commit's files: they must be the same.
DIRTY=$(git status --porcelain --untracked-files=all -- "${INPUTS[@]}")
if [ -n "$DIRTY" ]; then
  printf '::error::commit these before deploying the runner:\n%s\n' "$DIRTY" >&2
  exit 1
fi
# git's own hash of each file's contents, the same on every machine. The week is in the tag so that Debian's and
# chromium's updates still arrive: the first deploy of each ISO week builds. git runs on its own line, or a failure
# of it would hash to a tag like any other.
FILES=$(git -c core.quotepath=true ls-files -s -- "${INPUTS[@]}")
HASH=$(printf '%s\nnetwork: %s\n' "$FILES" "${NETWORK_FLAGS[*]-}" | git hash-object --stdin)
IMAGE="$REGISTRY/$P/runner/runner:$(date -u +%G-W%V)-${HASH:0:16}"

# A lookup that fails for any reason counts as no image: it builds, and both jobs take the new one.
if gcloud artifacts docker images describe "$IMAGE" --project "$P" >/dev/null 2>&1; then
  echo "== Already built: $IMAGE"
  BUILT=
else
  echo "== Build and push $IMAGE"
  # Cloud Run runs amd64: built for it even on an Apple Silicon Mac (emulated, slower). From nothing, as CI always
  # does: a laptop's old layers would otherwise pass for this week's.
  docker build --platform linux/amd64 --pull --no-cache -f apps/runner/Dockerfile -t "$IMAGE" .
  gcloud auth print-access-token | docker login -u oauth2accesstoken --password-stdin "https://$REGISTRY"
  docker push "$IMAGE"
  docker logout "https://$REGISTRY" >/dev/null # the token was only for this push
  BUILT=1
fi

# Whether a job already runs this image and Cloud Run took it. A lookup that fails says no, and updates the job.
runs_image() { # job
  gcloud run jobs describe "$1" --region "$R" --project "$P" --format json 2>/dev/null |
    jq -e --arg image "$IMAGE" '.spec.template.spec.template.spec.containers[0].image == $image
      and any(.status.conditions[]?; .type == "Ready" and .status == "True")' >/dev/null
}

# One job per size (agents.size): Cloud Run cannot change CPU or memory per execution, only the timeout.
# `standard` holds most of Órdago's agents (they asked for up to 2 CPU and 4Gi); `large` holds Orgánico,
# SEO and Desarrollo. It had 4 CPU and 16Gi until 2027-01-01: over the two weeks before, its busiest run peaked at 46 %
# of that memory (7.4 GB) and passed 2 CPU in 19 of 312 hours. A run killed for memory is the sign to go back.
# The engine names them RUNNER_JOB and RUNNER_JOB_LARGE.
SIZES=("agent-runner 2 4Gi" "agent-runner-large 2 8Gi")

for size in "${SIZES[@]}"; do
  read -r JOB CPU MEMORY <<<"$size"
  echo "== The job $JOB ($CPU CPU, $MEMORY)"
  if [ -z "$BUILT" ] && runs_image "$JOB"; then
    echo "Already on this image: left alone"
  else
    # One task, no retries: a run's nonce gives its spec once, so a retry could not start; a run that fails
    # reports it, and a person asks again. The task timeout is the most any run may take (3 hours, Desarrollo):
    # each run asks for its agent's own (agents.timeout_seconds, at most this).
    if gcloud run jobs describe "$JOB" --region "$R" --project "$P" >/dev/null 2>&1; then VERB=update; else VERB=create; fi
    gcloud run jobs "$VERB" "$JOB" --project "$P" --region "$R" --image "$IMAGE" \
      --service-account "$RUNNER_SA" --tasks 1 --max-retries 0 --task-timeout 3h \
      --cpu "$CPU" --memory "$MEMORY" ${NETWORK_FLAGS[@]+"${NETWORK_FLAGS[@]}"} >/dev/null
  fi

  echo "== The engine may start $JOB, with overrides, and nothing else"
  gcloud run jobs add-iam-policy-binding "$JOB" --project "$P" --region "$R" \
    --member "serviceAccount:$ENGINE_SA" --role roles/run.jobsExecutorWithOverrides >/dev/null
done

echo "== Tag the image in use, which the cleanup never deletes (scripts/setup-image-cleanup.sh)"
gcloud artifacts docker tags add "$IMAGE" "${IMAGE%:*}:live" --project "$P" --quiet

echo "Runner jobs ($GHOSTAFF_ENV) deployed with $IMAGE, running as $RUNNER_SA."
