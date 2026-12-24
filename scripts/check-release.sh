#!/usr/bin/env bash
# Whether an environment is ready for the release that deploys it (docs/plans/ongoing/environments.md). Only
# reads, and never a secret's value: names, states and public settings.
#
#   bash scripts/check-release.sh prod   # or beta, which should pass
#
# What it could not read counts as not ready, never as fine. Exits 1 while something needed before the release
# is missing. What can only exist after the first deploy, and what is a choice, is listed and never fails it.
#
# Needs gcloud signed in as ghostaff.ai@gmail.com, and SUPABASE_ACCESS_TOKEN (a token that may read the project's
# Auth settings, supabase.com/dashboard/account/tokens) for what Supabase shows only to its owners: type it with
# `read -rs SUPABASE_ACCESS_TOKEN && export SUPABASE_ACCESS_TOKEN`, so it stays out of the shell's history.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/env.sh "${1:-}"

# Each check runs beside the others, four at a time (gcloud takes seconds to start), and prints in its own order.
lines=$(mktemp -d)
trap 'rm -rf "$lines"' EXIT
count=0
check() { # MISSING|later <what> <what to do> <command…>
  local level=$1 what=$2 fix=$3 file
  shift 3
  count=$((count + 1))
  file=$lines/$(printf '%03d' "$count")
  # Until the check has its answer, it is missing: one that dies half way never passes.
  printf '  %-8s %s: the check did not finish\n' "$level" "$what" >"$file"
  while [ "$(jobs -rp | wc -l)" -ge 4 ]; do sleep 0.1; done
  { if "$@" >/dev/null 2>&1; then echo "  ok       $what" >"$file"; else printf '  %-8s %s: %s\n' "$level" "$what" "$fix" >"$file"; fi; } &
}
need() { check MISSING "$@"; }
wish() { check later "$@"; }
title() { count=$((count + 1)); echo "$1" >"$lines/$(printf '%03d' "$count")"; }
# says <expected> <command…>: the command answers and its answer contains <expected>.
says() { local expected=$1 answer; shift; answer=$("$@" 2>/dev/null) || return 1; [[ "$answer" == *"$expected"* ]]; }
is() { [ "$1" = "$2" ]; }
get() { curl -sS --max-time 20 "$@"; }

title "== Supabase ($SUPABASE_REF)"
# Auth answers 401 without a key; a paused project has no address at all.
code=$(get -o /dev/null -w '%{http_code}' "$SUPABASE_URL/auth/v1/health" 2>/dev/null) || code=000
need "the project answers" "it is paused or down ($code): resume it in Supabase's dashboard" is "$code" 401
# Its role too: the service_role key looks the same and must never be in this public file.
key=$(node -e 'try{const k=JSON.parse(Buffer.from(process.argv[1].split(".")[1],"base64url"));console.log(k.role,k.ref)}catch{}' "$SUPABASE_ANON_KEY")
need "its public key is in scripts/env.sh" "copy anon, never service_role, from Settings, API Keys, Legacy" is "$key" "anon $SUPABASE_REF"
settings=$(get --fail "$SUPABASE_URL/auth/v1/settings" -H "apikey: $SUPABASE_ANON_KEY" 2>/dev/null) || settings='{}'
setting() { jq -e "$1" <<<"$settings"; }
need "«Confirm email» is on" "Authentication, Sign In / Providers, Email" setting '.mailer_autoconfirm == false'
need "new people may sign up" "Authentication, Sign In / Providers" setting '.disable_signup == false'
need "Google and Apple are on" "Authentication, Sign In / Providers" setting '.external.google and .external.apple'
need "the ghosts' parts are served" "bash scripts/ghost-parts.sh upload $GHOSTAFF_ENV" bash scripts/ghost-parts.sh check "$GHOSTAFF_ENV"

auth='{}'
if [ -n "${SUPABASE_ACCESS_TOKEN:-}" ]; then
  # Through stdin: a header on the command line shows in the machine's process list.
  auth=$(printf 'header = "Authorization: Bearer %s"\n' "$SUPABASE_ACCESS_TOKEN" |
    get --fail -K - "https://api.supabase.com/v1/projects/$SUPABASE_REF/config/auth" 2>/dev/null) || auth='{}'
fi
[ "$auth" != '{}' ] || title "  (not read, so MISSING below: set SUPABASE_ACCESS_TOKEN, or look in the dashboard)"
owned() { jq -e "$1" <<<"$auth"; }
need "mail goes out through our own SMTP" "Authentication, Emails, SMTP Settings" owned '(.smtp_host // "") != ""'
for mail in confirmation magic_link; do
  need "the $mail email carries the code" "Authentication, Emails: supabase/templates/magic_link.html" \
    owned "(.mailer_templates_${mail}_content // \"\") | test(\"\\\\{\\\\{ *\\\\.Token *\\\\}\\\\}\")"
done
need "the app's address may be returned to" "Authentication, URL Configuration: ghostaff://**" owned '(.uri_allow_list // "") | contains("ghostaff://**")'

title "== Google Cloud ($P)"
secret() { # it has an enabled version
  local versions
  versions=$(gcloud secrets versions list "$1" --project "$P" --filter state=ENABLED --format 'value(name)') && [ -n "$versions" ]
}
setup="bash scripts/setup-env.sh $GHOSTAFF_ENV"
for name in SUPABASE_SERVICE_ROLE_KEY RECORD_WEBHOOK_SECRET github-app-registro-key google-oauth-connectors-secret; do
  need "the secret $name" "$setup" secret "$name"
done
need "CI may deploy from $DEPLOY_BRANCH only" "$setup" says "assertion.ref == 'refs/heads/$DEPLOY_BRANCH'" \
  gcloud iam workload-identity-pools providers describe ghostaff-app --location global --workload-identity-pool github --project "$P" --format 'value(attributeCondition)'
need "the customers' project $TENANTS_P" "$setup" says ACTIVE gcloud projects describe "$TENANTS_P" --format 'value(lifecycleState)'
need "links to an export stay out of the log" "$setup" says export-links gcloud logging sinks describe _Default --project "$P" --format 'value(exclusions.name)'
need "the bucket $P-closings" "$setup" gcloud storage buckets describe "gs://$P-closings"
need "the usage dataset" "$setup" bq --project_id "$P" show --dataset "$P:usage"
store="bash scripts/setup-record-store.sh $GHOSTAFF_ENV"
need "the record store runs" "$store" says RUNNING gcloud compute instances describe record-store --zone "$R-b" --project "$P" --format 'value(status)'
need "the record store has its daily copy" "$store" says record-store-daily gcloud compute disks describe record-store-data --zone "$R-b" --project "$P" --format 'value(resourcePolicies)'
need "the secret FORGEJO_ADMIN_TOKEN" "$store" secret FORGEJO_ADMIN_TOKEN

title "  (not checked here: the SUPABASE_ACCESS_TOKEN GitHub gives the deploy)"
title "== After the first deploy, or a choice"
wish "the engine answers" "it comes with the first deploy" get --fail "$ENGINE_URL/ready"
# The first deploy makes the schema: exposing one that is not there would break the whole API.
# PostgREST answers PGRST205 (no such table) in a schema it exposes, PGRST106 in one it doesn't.
wish "the schema health is exposed" "Integrations, Data API, Settings, Exposed schemas" \
  says PGRST205 get "$SUPABASE_URL/rest/v1/no_such_table" -H "apikey: $SUPABASE_ANON_KEY" -H 'Accept-Profile: health'
wish "the engine's alerts" "once it is up: ALERT_EMAIL=<address> bash scripts/setup-alerts.sh $GHOSTAFF_ENV" \
  says "engine-no-tick ($GHOSTAFF_ENV)" gcloud alpha monitoring policies list --project "$P" --format 'value(displayName)'
# A production nobody uses yet needs neither; the first person does.
wish "the secret apns-auth-key (notices on iPhones)" "node scripts/apns-key.mjs $GHOSTAFF_ENV …" secret apns-auth-key
wish "Google has the web client's secret" "Authentication, Sign In / Providers, Google" owned '(.external_google_secret // "") != ""'
wish "deletion for good" "a founder sets CLOSINGS_BUCKET in scripts/env.sh" test -n "$CLOSINGS_BUCKET"
wish "usage figures" "set USAGE_DATASET in scripts/env.sh once the dataset exists" test -n "$USAGE_DATASET"
wish "the browser's live view" "the secret SUPABASE_JWT_SECRET" secret SUPABASE_JWT_SECRET

wait
cat "$lines"/*
missing=$(cat "$lines"/* | grep -c '^  MISSING ' || true)
if [ "$missing" -gt 0 ]; then echo "$GHOSTAFF_ENV is NOT ready: $missing missing" >&2; exit 1; fi
echo "$GHOSTAFF_ENV is ready"
