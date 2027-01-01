#!/usr/bin/env bash
# Tests scripts/setup-image-cleanup.sh against a stand-in for gcloud: both repositories get the rules, and neither
# does while an image in use has no `live` tag.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
failures=0
fail() { echo "FAIL: $1" >&2; failures=$((failures + 1)); }
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cat >"$tmp/gcloud" <<'FAKE'
#!/usr/bin/env bash
echo "gcloud $*" >>"$FAKE_LOG"
case "$*" in
  "artifacts docker images describe"*) [[ " $FAKE_LIVE " == *" $5 "* ]] ;;
esac
FAKE
chmod +x "$tmp/gcloud"
setup() { # images tagged live
  : >"$tmp/log"
  FAKE_LOG="$tmp/log" FAKE_LIVE="$1" PATH="$tmp:$PATH" bash "$root/scripts/setup-image-cleanup.sh" beta >"$tmp/out" 2>&1
}
base=europe-west1-docker.pkg.dev/ghostaff-beta

setup "$base/engine/engine:live $base/runner/runner:live" || fail "both live: exited $? ($(tail -3 "$tmp/out"))"
for repo in engine runner; do
  grep -q "set-cleanup-policies $repo .*--policy scripts/image-cleanup.json --no-dry-run" "$tmp/log" || fail "both live: $repo got no rules"
done

setup "$base/engine/engine:live" && fail "runner not live: exited 0"
grep -q "set-cleanup-policies" "$tmp/log" && fail "runner not live: rules set anyway"
grep -q "runner in ghostaff-beta has no image tagged live" "$tmp/out" || fail "runner not live: no reason printed"

# The rule that keeps the image in use names the tag the deploy scripts move.
jq -e 'any(.[]; .action.type == "Keep" and .condition.tagPrefixes == ["live"])' "$root/scripts/image-cleanup.json" >/dev/null ||
  fail "no rule keeps the live image"

if [ "$failures" -gt 0 ]; then
  echo "$failures failure(s)" >&2
  exit 1
fi
echo "setup-image-cleanup.sh: all good"
