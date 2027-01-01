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
  # FAKE_SECRETS: the secrets this project holds, space-separated; none by default.
  "secrets describe"*) for s in ${FAKE_SECRETS:-}; do [ "$3" = "$s" ] && exit 0; done; exit 1 ;;
  # FAKE_JWT_VERSIONS: how many enabled versions SUPABASE_JWT_SECRET has, one line each; many fill a pipe.
  "secrets versions list SUPABASE_JWT_SECRET"*)
    [ -n "${FAKE_JWT_VERSIONS:-}" ] || exit 1
    for ((i = 1; i <= FAKE_JWT_VERSIONS; i++)); do echo "projects/1002624835789/secrets/SUPABASE_JWT_SECRET/versions/$i"; done
    exit 0 ;;
  "compute addresses describe"* | "secrets versions list"*) exit 1 ;;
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
  logged "run deploy engine .*WORDS_EXPIRE_AGENTS=7cefe08a-" || fail "existing: the engine is not told whose words expire"
  logged "run deploy engine .*--no-traffic --tag $tag" || fail "existing: not deployed with --no-traffic --tag $tag"
  logged "curl https://$tag---engine-1.europe-west1.run.app/ready" || fail "existing: the tagged revision's /ready not checked"
  logged "run services update-traffic engine .*--to-latest --remove-tags $tag" || fail "existing: traffic not moved"
  logged "artifacts docker tags add .*/engine/engine:${tag#c} .*/engine/engine:live" || fail "existing: the image in use is not tagged live"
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
  logged "docker tags add" && fail "existing, not ready: tagged live"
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

# Ghostaff's WhatsApp and Instagram: each on with its three secrets, the Meta app's secret passed once.
FAKE_SECRETS="meta-app-secret whatsapp-token whatsapp-verify-token instagram-channel-token instagram-verify-token" deploy 1 '*' ||
  fail "channels: exited $? ($(tail -3 "$fakes/out"))"
deployed=$(grep "run deploy engine" "$fakes/log")
[[ "$deployed" == *"INSTAGRAM_ACCOUNT_ID=17841457569222513,INSTAGRAM_USERNAME=ghostaff.ai"* ]] || fail "channels: Instagram's ids not set"
[[ "$deployed" == *"INSTAGRAM_CHANNEL_TOKEN=instagram-channel-token:latest"* ]] || fail "channels: Instagram's token not set"
[[ "$deployed" == *"WHATSAPP_TOKEN=whatsapp-token:latest"* ]] || fail "channels: WhatsApp's token not set"
[ "$(grep -o 'META_APP_SECRET=' <<<"$deployed" | wc -l | tr -d ' ')" = 1 ] || fail "channels: the Meta app's secret not passed exactly once"
# Without Instagram's token, Instagram stays off and says why; WhatsApp is unaffected.
FAKE_SECRETS="meta-app-secret whatsapp-token whatsapp-verify-token instagram-verify-token" deploy 1 '*' || fail "channels, no token: exited $?"
grep -q "Instagram off: no instagram-channel-token in ghostaff-beta" "$fakes/out" || fail "channels, no token: no reason printed"
grep "run deploy engine" "$fakes/log" | grep -q "INSTAGRAM_" && fail "channels, no token: Instagram set anyway"
grep "run deploy engine" "$fakes/log" | grep -q "WHATSAPP_TOKEN=" || fail "channels, no token: WhatsApp dropped"

# The browser's live view: on with the anon key and an enabled JWT secret, however many versions gcloud lists. A
# check that stops reading early (grep -q) breaks gcloud's pipe, and under pipefail would turn the view off.
tree=$(mktemp -d)
trap 'rm -rf "$fakes" "$tree"' EXIT
mkdir "$tree/scripts"
cp "$root/scripts/deploy-engine.sh" "$tree/scripts/"
printf 'source "%s/scripts/env.sh" "$@"\nexport SUPABASE_ANON_KEY=anon-key\n' "$root" >"$tree/scripts/env.sh"
live_view() { # versions
  : >"$fakes/log"
  GIT_DIR="$(git -C "$root" rev-parse --absolute-git-dir)" FAKE_JWT_VERSIONS="$1" FAKE_LOG="$fakes/log" FAKE_SERVICE=1 FAKE_READY='*' \
    FAKE_TAG="$tag" READY_TRIES=2 READY_WAIT=0 PATH="$fakes/bin:$PATH" bash "$tree/scripts/deploy-engine.sh" beta >"$fakes/out" 2>&1
}
for versions in 1 20000; do
  live_view "$versions" || fail "live view, $versions version(s): exited $? ($(tail -3 "$fakes/out"))"
  deployed=$(grep "run deploy engine" "$fakes/log" || true)
  [[ "$deployed" == *"SUPABASE_ANON_KEY=anon-key"* && "$deployed" == *"SUPABASE_JWT_SECRET=SUPABASE_JWT_SECRET:latest"* ]] ||
    fail "live view, $versions version(s): not turned on ($(grep 'live view' "$fakes/out" || true))"
done
live_view "" || fail "live view, no secret: exited $?"
grep -q "Browser live view off" "$fakes/out" || fail "live view, no secret: no reason printed"
grep "run deploy engine" "$fakes/log" | grep -q "SUPABASE_JWT_SECRET" && fail "live view, no secret: turned on anyway"

if [ "$failures" -gt 0 ]; then
  echo "$failures failure(s)" >&2
  exit 1
fi
echo "deploy-engine.sh: all good"
