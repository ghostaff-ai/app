#!/usr/bin/env bash
# Tests scripts/env.sh: each environment's values, and a missing or unknown one refused.
set -euo pipefail

script="$(dirname "$0")/env.sh"
failures=0
fail() { echo "FAIL: $1" >&2; failures=$((failures + 1)); }

# Sources env.sh in a clean subshell and prints one variable.
value() { (unset CI CLOUDSDK_ACTIVE_CONFIG_NAME; source "$script" "$1" >/dev/null && eval "printf '%s' \"\${$2}\""); }

expect() { # env var expected
  local got
  got=$(value "$1" "$2") || { fail "$1: sourcing failed"; return; }
  [ "$got" = "$3" ] || fail "$1 $2: expected '$3', got '$got'"
}

expect beta P ghostaff-beta
expect beta PROJECT_NUMBER 1002624835789
expect beta ENGINE_URL https://engine-1002624835789.europe-west1.run.app
expect beta SUPABASE_REF rggvcvnstbitbdptiwtk
expect beta SUPABASE_URL https://rggvcvnstbitbdptiwtk.supabase.co
expect beta DEPLOY_BRANCH develop
# Lessons and our harness's trial are on beta only (learning-from-finished-work.md, own-harness.md).
expect beta LESSON_REVIEWS "ghostaff ordago"
expect prod LESSON_REVIEWS ""
# Órdago promises its players the 90 days (wordsExpire.ts): Comunidad stays on the list.
expect beta WORDS_EXPIRE_AGENTS 7cefe08a-87fb-4484-9dde-fa6e2a45b2d8
expect prod WORDS_EXPIRE_AGENTS ""
# ghostaff.ai's leads reach the founders' space, which is on beta (leads.ts).
expect beta LEADS_ORG ghostaff
expect beta REPORTS_ORG ghostaff
expect prod LEADS_ORG ""
expect prod REPORTS_ORG ""
expect beta HARNESS_TRIAL_AGENTS "7cefe08a-87fb-4484-9dde-fa6e2a45b2d8 8b953cdb-248c-4b36-a15d-956340f1253f ddcd8119-8320-4e14-b41f-3fbd32f0ffb6"
expect prod HARNESS_TRIAL_AGENTS ""
expect beta HARNESS_WEB_AGENTS ""
expect prod HARNESS_WEB_AGENTS ""
expect prod HARNESS_TRIAL_RUNS ""
# One that doesn't read names no job, silently.
for run in $(value beta HARNESS_TRIAL_RUNS); do
  [[ "$run" =~ ^[0-9a-f-]{36}:[0-9a-f]{64}$ ]] || fail "beta HARNESS_TRIAL_RUNS: '$run' is not <agent id>:<sha256>"
done
expect beta WIF_PROVIDER projects/1002624835789/locations/global/workloadIdentityPools/github/providers/ghostaff-app
expect beta DEPLOYER_SA deployer@ghostaff-beta.iam.gserviceaccount.com
expect beta R europe-west1
expect beta TENANTS_P ghostaff-tenants-beta
expect beta EMULATORS_P ghostaff-emulators-beta
expect beta FIREBASE_PROJECT ghostaff-beta
expect beta WHATSAPP_PHONE_NUMBER_ID 1538276889366674
expect beta INSTAGRAM_ACCOUNT_ID 17841457569222513
expect beta INSTAGRAM_USERNAME ghostaff.ai

expect prod P ghostaff-prod
expect prod PROJECT_NUMBER 664656500315
expect prod ENGINE_URL https://engine-664656500315.europe-west1.run.app
expect prod TENANTS_P ghostaff-tenants-prod
expect prod EMULATORS_P ''
expect prod SUPABASE_REF krhhndjjqmmkzjmwwazv
expect prod SUPABASE_URL https://krhhndjjqmmkzjmwwazv.supabase.co
expect prod DEPLOY_BRANCH main
expect prod DEPLOYER_SA deployer@ghostaff-prod.iam.gserviceaccount.com
expect prod FIREBASE_PROJECT ghostaff-prod
expect prod INSTAGRAM_ACCOUNT_ID ''

# Each environment's public key is its own project's, and never the service_role one, which looks the same (AGENTS.md, rule 3).
for env in beta prod; do
  key=$(node -e 'const k=JSON.parse(Buffer.from(process.argv[1].split(".")[1]??"","base64url"));console.log(k.role,k.ref)' "$(value "$env" SUPABASE_ANON_KEY)" 2>/dev/null) || key=unreadable
  [ "$key" = "anon $(value "$env" SUPABASE_REF)" ] || fail "$env SUPABASE_ANON_KEY: expected its project's anon key, got '$key'"
done

# A laptop picks a gcloud configuration; CI uses the credentials its auth step set.
gcloud_home=$(mktemp -d)
trap 'rm -rf "$gcloud_home"' EXIT
mkdir "$gcloud_home/configurations"
configuration() { CLOUDSDK_CONFIG="$gcloud_home" value beta CLOUDSDK_ACTIVE_CONFIG_NAME; }
[ "$(configuration)" = ghostaff-prod ] || fail "outside CI the gcloud configuration defaults to 'ghostaff-prod', Jaime's"
touch "$gcloud_home/configurations/config_ghostaff"
[ "$(configuration)" = ghostaff ] || fail "outside CI the gcloud configuration is 'ghostaff' where there is one, Álvaro's"
in_ci=$( (export CI=true; unset CLOUDSDK_ACTIVE_CONFIG_NAME; source "$script" beta >/dev/null; printf '%s' "${CLOUDSDK_ACTIVE_CONFIG_NAME:-}") )
[ -z "$in_ci" ] || fail "in CI no gcloud configuration is set, got '$in_ci'"

for bad in "" staging; do
  err=$( (source "$script" $bad) 2>&1 >/dev/null ) && code=0 || code=$?
  [ "$code" = 2 ] || fail "'$bad': expected exit 2, got $code"
  case "$err" in *usage:*) ;; *) fail "'$bad': expected usage on stderr, got '$err'" ;; esac
done

if [ "$failures" -gt 0 ]; then echo "$failures failure(s)" >&2; exit 1; fi
echo "env.sh: all checks passed"
