#!/usr/bin/env bash
# Tests scripts/check-release.sh against stand-ins for gcloud, bq and curl: ready only when every answer is
# there, not ready when one is missing or can't be read, and no secret's value or token in what it prints.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
failures=0
fail() { echo "FAIL: $1" >&2; failures=$((failures + 1)); }
fakes=$(mktemp -d)
trap 'rm -rf "$fakes"' EXIT
mkdir "$fakes/bin"
# FAKE_BREAK: calls that contain it fail.
cat >"$fakes/bin/gcloud" <<'FAKE'
#!/usr/bin/env bash
[ -n "${FAKE_BREAK:-}" ] && [[ "$*" == *"$FAKE_BREAK"* ]] && exit 1
[ -n "${FAKE_KILL:-}" ] && [[ "$*" == *"$FAKE_KILL"* ]] && { kill -9 "$PPID"; exit 1; }
case "$*" in
  "secrets versions list $FAKE_EMPTY_SECRET "*) ;;
  "secrets versions list"*) echo 1 ;;
  *"providers describe"*) echo "assertion.ref == 'refs/heads/develop'" ;;
  "projects describe"*) echo ACTIVE ;;
  "logging sinks describe"*) echo export-links ;;
  "storage buckets describe"*) echo bucket ;;
  *"instances describe"*) echo RUNNING ;;
  *"disks describe"*) echo record-store-daily ;;
  *"policies list"*) echo "engine-no-tick (beta)" ;;
  *) exit 1 ;;
esac
FAKE
cat >"$fakes/bin/curl" <<'FAKE'
#!/usr/bin/env bash
[ -n "${FAKE_BREAK:-}" ] && [[ "$*" == *"$FAKE_BREAK"* ]] && exit 6
url="${*: -1}"
[[ "$*" == *sbp_token* ]] && echo "$*" >>"$FAKE_LEAK"
case "$*" in
  *auth/v1/health*) printf 401 ;;
  *auth/v1/settings*) echo "{\"mailer_autoconfirm\":$FAKE_AUTOCONFIRM,\"disable_signup\":false,\"external\":{\"google\":true,\"apple\":true}}" ;;
  *no_such_table*) echo '{"code":"PGRST205"}' ;;
  *config/auth*) cat >/dev/null; echo '{"smtp_host":"smtp","mailer_templates_confirmation_content":"<b>{{ .Token }}</b>","mailer_templates_magic_link_content":"{{ .Token }}","external_google_secret":"hidden-value","uri_allow_list":"ghostaff://**"}' ;;
  *ghost-parts/*) f="$FAKE_ROOT/supabase/storage/ghost-parts/${url##*/}"; printf '200 %s' "$(wc -c <"$f" | tr -d ' ')" ;;
  *) echo '{}' ;;
esac
FAKE
printf '#!/usr/bin/env bash\nexit 0\n' >"$fakes/bin/bq"
chmod +x "$fakes/bin/"*

run() { # [VAR=value…]: exit code in $code, output in $out
  code=0
  out=$(env FAKE_ROOT="$root" FAKE_LEAK="$fakes/leak" FAKE_AUTOCONFIRM=false FAKE_EMPTY_SECRET=none \
    SUPABASE_ACCESS_TOKEN=sbp_token PATH="$fakes/bin:$PATH" "$@" bash "$root/scripts/check-release.sh" beta 2>&1) || code=$?
}
misses() { # <line it must name> [VAR=value…]
  local line=$1; shift
  run "$@"
  [ "$code" = 1 ] || fail "$*: expected exit 1, got $code"
  [[ "$out" == *"MISSING  $line"* ]] || fail "$*: '$line' not named as missing: $out"
}

run
[ "$code" = 0 ] || fail "everything there: exit $code: $out"
[[ "$out" == *"beta is ready"* ]] || fail "everything there: not said ready"
[[ "$out" != *hidden-value* && "$out" != *sbp_token* && ! -e "$fakes/leak" ]] || fail "a secret or the token shows"
# A key of the right project but the wrong role: in a copy of the scripts, as env.sh holds it.
copy="$fakes/copy"; mkdir -p "$copy/supabase/storage"; cp -RP "$root/scripts" "$copy/"; cp -RP "$root/supabase/storage/ghost-parts" "$copy/supabase/storage/"
payload=$(printf '{"ref":"rggvcvnstbitbdptiwtk","role":"service_role"}' | base64 | tr -d '\n=' | tr '+/' '-_')
sed -i.bak "s/^\( *export SUPABASE_ANON_KEY=\)\"ey.*/\1\"x.$payload.x\"/" "$copy/scripts/env.sh"
real=$root; root=$copy
misses "its public key is in scripts/env.sh"
root=$real
# A check killed before it answers.
misses "the record store runs" FAKE_KILL="instances describe"
misses "«Confirm email» is on" FAKE_AUTOCONFIRM=true
misses "the project answers" FAKE_BREAK=supabase.co
misses "mail goes out through our own SMTP" SUPABASE_ACCESS_TOKEN=
misses "the secret RECORD_WEBHOOK_SECRET" FAKE_EMPTY_SECRET=RECORD_WEBHOOK_SECRET
misses "the record store runs" FAKE_BREAK="instances describe"

if [ "$failures" -gt 0 ]; then echo "$failures failure(s)" >&2; exit 1; fi
echo "check-release.sh: all checks passed"
