#!/usr/bin/env bash
# Tests scripts/deploy-runner.sh against stand-ins for gcloud and docker that remember what was pushed and what each
# job runs: it builds only when something the image is made of changed, and any doubt builds or updates.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
failures=0
fail() { echo "FAIL: $1" >&2; failures=$((failures + 1)); }
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE # set when a git hook runs this

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin" "$tmp/state"
export FAKE_LOG="$tmp/log" FAKE_STATE="$tmp/state" FAKE_WEEK=2026-W52
cat >"$tmp/bin/gcloud" <<'FAKE'
#!/usr/bin/env bash
echo "gcloud $*" >>"$FAKE_LOG"
case "$*" in
  "auth print-access-token"*) echo token ;;
  "compute addresses describe"*) [ "${FAKE_NETWORK:-1}" = 1 ] ;;
  "artifacts docker images describe"*) [ -z "${FAKE_LOOKUP_FAILS:-}" ] && grep -qxF -- "$5" "$FAKE_STATE/pushed" ;;
  "run jobs describe"*)
    # FAKE_JOB_LOOKUP_FAILS: reading a job's details fails, though the job is there.
    [[ -n "${FAKE_JOB_LOOKUP_FAILS:-}" && "$*" == *"--format json"* ]] && exit 1
    [ -f "$FAKE_STATE/$4" ] || exit 1
    echo '{"spec":{"template":{"spec":{"template":{"spec":{"containers":[{"image":"'"$(cat "$FAKE_STATE/$4")"'"}]}}}}},"status":{"conditions":[{"type":"Ready","status":"'"${FAKE_READY:-True}"'"}]}}' ;;
  "run jobs update"* | "run jobs create"*)
    job=$4
    while [ "$1" != --image ]; do shift; done
    echo "$2" >"$FAKE_STATE/$job" ;;
  "run jobs add-iam-policy-binding"*) ;;
  "artifacts docker tags add"*) echo "$5 $6" >"$FAKE_STATE/live" ;;
  *) echo "unexpected: gcloud $*" >&2; exit 1 ;;
esac
FAKE
cat >"$tmp/bin/docker" <<'FAKE'
#!/usr/bin/env bash
echo "docker $*" >>"$FAKE_LOG"
case "$1" in
  login) cat >/dev/null ;;
  push) echo "$2" >>"$FAKE_STATE/pushed" ;;
esac
FAKE
printf '#!/usr/bin/env bash\n[ "$*" = "-u +%%G-W%%V" ] || exit 1\necho "$FAKE_WEEK"\n' >"$tmp/bin/date"
chmod +x "$tmp/bin/"*

# A repo of its own with what the image is made of, read from the Dockerfile, to change file by file.
tree="$tmp/tree"
copied=()
while read -r source; do copied+=("$source"); done < <(
  awk '$1 == "COPY" { for (i = 2; i < NF; i++) print $i }' "$root/apps/runner/Dockerfile" | sort -u)
[ "${#copied[@]}" -ge 8 ] || fail "the Dockerfile's COPY lines were not read: ${copied[*]-}"
while read -r file; do
  mkdir -p "$tree/$(dirname "$file")"
  cp "$root/$file" "$tree/$file"
done < <(cd "$root" && git ls-files -- "${copied[@]}" apps/runner/Dockerfile apps/engine/package.json scripts/env.sh; echo apps/runner/Dockerfile.dockerignore; echo scripts/deploy-runner.sh)
in_tree() { git -C "$tree" -c user.name=test -c user.email=test@example.com -c commit.gpgsign=false "$@"; }
commit() { in_tree add -A && in_tree commit -qm "$1" --no-verify; }
in_tree init -q
commit start

run() {
  : >"$FAKE_LOG"
  PATH="$tmp/bin:$PATH" bash "$tree/scripts/deploy-runner.sh" beta >"$tmp/out" 2>&1
}
deploy() { run || fail "$1: exited with an error ($(tail -3 "$tmp/out"))"; }
count() { grep -c -- "$1" "$FAKE_LOG" || true; }
# What the last deploy did: images built and pushed, jobs given an image. The engine's permission is always renewed.
did() { # case builds job-updates
  [ "$(count '^docker build')" = "$2" ] || fail "$1: $(count '^docker build') builds, not $2"
  [ "$(count '^docker push')" = "$2" ] || fail "$1: $(count '^docker push') pushes, not $2"
  [ "$(count '^gcloud run jobs \(update\|create\)')" = "$3" ] || fail "$1: $(count '^gcloud run jobs \(update\|create\)') jobs updated, not $3"
  [ "$(count 'add-iam-policy-binding .*roles/run.jobsExecutorWithOverrides')" = 2 ] || fail "$1: the engine's permission not set on both jobs"
  local image; image=$(cat "$FAKE_STATE/agent-runner")
  [ "$(cat "$FAKE_STATE/live")" = "$image ${image%:*}:live" ] || fail "$1: the image in use is not tagged live"
}

# docker reads the runner's own .dockerignore instead of the root's: nothing the root keeps out may come back.
missing=$(grep -vxFf "$root/apps/runner/Dockerfile.dockerignore" "$root/.dockerignore" || true)
[ -z "$missing" ] || fail "apps/runner/Dockerfile.dockerignore lacks lines of .dockerignore: $missing"

deploy "first"
did "first" 1 2
[ "$(count '^gcloud run jobs create')" = 2 ] || fail "first: the jobs were not created"
first=$(cat "$FAKE_STATE/agent-runner")
[[ "$first" == europe-west1-docker.pkg.dev/ghostaff-beta/runner/runner:2026-W52-* ]] || fail "first: the image is $first"
grep -q "jobs create agent-runner-large .*--cpu 4 --memory 16Gi --network default" "$FAKE_LOG" || fail "first: the large job's settings"

deploy "unchanged"
did "unchanged" 0 0
echo '// change' >>"$tree/packages/shared/test/$(ls "$tree/packages/shared/test" | grep '\.ts$' | head -1)"
echo ' ' >>"$tree/apps/engine/package.json"
echo '// change' >>"$tree/packages/shared/src/services/index.ts"
commit "a test, the engine and the services, which the image does not hold"
deploy "outside the image"
did "outside the image" 0 0

FAKE_LOOKUP_FAILS=1 deploy "registry lookup fails"
did "registry lookup fails" 1 2
FAKE_JOB_LOOKUP_FAILS=1 deploy "job lookup fails"
did "job lookup fails" 0 2
FAKE_READY=False deploy "a job that did not take its image"
did "a job that did not take its image" 0 2

echo other >"$FAKE_STATE/agent-runner-large"
deploy "one job on another image"
did "one job on another image" 0 1
[ "$(cat "$FAKE_STATE/agent-runner-large")" = "$first" ] || fail "one job on another image: left on it"

# Each thing the image or the jobs are made of. A COPY the script does not count fails here.
for input in "${copied[@]}" apps/runner/Dockerfile apps/runner/Dockerfile.dockerignore scripts/deploy-runner.sh; do
  file=$(in_tree ls-files -- "$input" ':(exclude,glob)**/test/**' | sed -n 1p)
  echo '# change' >>"$tree/$file"
  commit "$file"
  deploy "$input changed"
  did "$input changed" 1 2
done
echo x >"$tree/packages/shared/src/new.ts"
commit "a new file"
deploy "a new file"
did "a new file" 1 2

# Back to a commit whose image is there: the jobs move, nothing is built.
newest=$(cat "$FAKE_STATE/agent-runner")
in_tree rm -q packages/shared/src/new.ts
commit "revert"
deploy "reverted"
did "reverted" 0 2
[ "$(cat "$FAKE_STATE/agent-runner")" != "$newest" ] || fail "reverted: still on the newest image"

FAKE_NETWORK=0 deploy "no record store"
did "no record store" 1 2
FAKE_WEEK=2026-W53 deploy "another week"
did "another week" 1 2

# What would be built is not what the tag names: refused, with the file named and nothing touched.
echo x >"$tree/packages/shared/src/uncommitted.ts"
run && fail "uncommitted: exited 0"
grep -q "packages/shared/src/uncommitted.ts" "$tmp/out" || fail "uncommitted: the file is not named"
[ "$(count '^docker\|jobs')" = 0 ] || fail "uncommitted: something was deployed"

rm "$tree/packages/shared/src/uncommitted.ts"
echo '!packages/shared/src/record' >>"$tree/apps/runner/Dockerfile.dockerignore"
commit "a pattern the script cannot count"
run && fail "an exception in .dockerignore: exited 0"
[ "$(count '^docker')" = 0 ] || fail "an exception in .dockerignore: something was built"

if [ "$failures" -gt 0 ]; then
  echo "$failures failure(s)" >&2
  exit 1
fi
echo "deploy-runner.sh: all good"
