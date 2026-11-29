#!/usr/bin/env bash
# Tests scripts/deploy-engine.sh against stand-ins for gcloud, docker and curl: a new revision takes the
# traffic only once its /ready answers, and the very first deploy (no service yet) takes it at once.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
failures=0
fail() { echo "FAIL: $1" >&2; failures=$((failures + 1)); }

fakes=$(mktemp -d)
trap 'rm -rf "$fakes"' EXIT
mkdir "$fakes/bin"
# gcloud: logs every call; FAKE_SERVICE=1 when the service exists.
cat >"$fakes/bin/gcloud" <<'FAKE'
#!/usr/bin/env bash
echo "gcloud $*" >>"$FAKE_LOG"
case "$*" in
  "auth print-access-token"*) echo token ;;
  "run services list"*) [ "${FAKE_SERVICE:-0}" = 1 ] && echo engine; exit 0 ;;
  "run services describe"*) echo '{"status":{"traffic":[{"revisionName":"engine-00001","percent":100},{"revisionName":"engine-00002","tag":"'"$FAKE_TAG"'","url":"https://'"$FAKE_TAG"'---engine-1.europe-west1.run.app"}]}}' ;;
  "secrets describe"* | "compute addresses describe"* | "secrets versions list"*) exit 1 ;;
  "scheduler jobs describe"*) exit 0 ;;
esac
FAKE
# curl: answers /ready when the URL matches FAKE_READY (a pattern), fails otherwise.
cat >"$fakes/bin/curl" <<'FAKE'
#!/usr/bin/env bash
url="${*: -1}"
echo "curl $url" >>"$FAKE_LOG"
[[ "$url" == $FAKE_READY ]] && { printf '{"ok":true}'; exit 0; }
exit 22
FAKE
printf '#!/usr/bin/env bash\n[ "$1" = login ] && cat >/dev/null\nexit 0\n' >"$fakes/bin/docker"
chmod +x "$fakes/bin/"*

tag="c$(git -C "$root" rev-parse --short HEAD)"

deploy() { # service-exists ready-pattern
  : >"$fakes/log"
  FAKE_LOG="$fakes/log" FAKE_SERVICE="$1" FAKE_READY="$2" FAKE_TAG="$tag" READY_TRIES=2 READY_WAIT=0 \
    PATH="$fakes/bin:$PATH" bash "$root/scripts/deploy-engine.sh" beta >"$fakes/out" 2>&1
}
logged() { grep -q -- "$1" "$fakes/log"; }

# An existing service, a ready revision: deployed without traffic under its tag, checked there, then promoted.
if deploy 1 '*'; then
  logged "run deploy engine .*--no-traffic --tag $tag" || fail "existing: not deployed with --no-traffic --tag $tag"
  logged "curl https://$tag---engine-1.europe-west1.run.app/ready" || fail "existing: the tagged revision's /ready not checked"
  logged "run services update-traffic engine .*--to-latest --remove-tags $tag" || fail "existing: traffic not moved"
  [ "$(grep -n 'curl https://c' "$fakes/log" | head -1 | cut -d: -f1)" -lt "$(grep -n 'update-traffic' "$fakes/log" | cut -d: -f1)" ] ||
    fail "existing: traffic moved before the check"
else
  fail "existing, ready: exited $? ($(tail -3 "$fakes/out"))"
fi

# An existing service, a revision that is not ready: fails, the traffic stays, the tick is left alone.
if deploy 1 'https://engine-*'; then
  fail "existing, not ready: exited 0"
else
  logged "update-traffic" && fail "existing, not ready: traffic moved"
  logged "scheduler jobs" && fail "existing, not ready: the tick was touched"
  grep -q "users stay on the revision before" "$fakes/out" || fail "existing, not ready: no reason printed"
fi

# The very first deploy: Cloud Run refuses --no-traffic on a new service, so it takes the traffic and is checked after.
if deploy 0 '*'; then
  logged "run deploy engine .*--no-traffic" && fail "first: deployed with --no-traffic"
  logged "update-traffic" && fail "first: update-traffic called"
  logged "curl https://engine-1002624835789.europe-west1.run.app/ready" || fail "first: /ready not checked"
else
  fail "first deploy: exited $? ($(tail -3 "$fakes/out"))"
fi

# The first deploy not ready: fails.
deploy 0 'nothing' && fail "first, not ready: exited 0"

if [ "$failures" -gt 0 ]; then
  echo "$failures failure(s)" >&2
  exit 1
fi
echo "deploy-engine.sh: all good"
