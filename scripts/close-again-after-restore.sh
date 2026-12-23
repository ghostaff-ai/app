#!/usr/bin/env bash
# After an environment's database is restored from a backup, so that nothing is deleted that shouldn't be, and what had
# begun to be is again (apps/engine/src/purge.ts). By the slips kept outside the database, it
# 1. gives their 30 days again to every organisation and account closing in the backup that has no slip: it may have been brought
#    back since, and only the lost database knew; and
# 2. closes again, as of the day it was, every one whose deletion had begun: the engine's next tick finishes it.
#
# Stop the engine's tick BEFORE restoring (`gcloud scheduler jobs pause`), run this, and only then resume it and let
# people in: a tick on the restored database would delete the first kind. Without `--yes` it only lists.
#
#   bash scripts/close-again-after-restore.sh beta|prod [--yes]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
env=${1:?beta or prod}
# shellcheck source=env.sh
source "$here/env.sh" "$env"

rpc() { bash "$here/db-admin.sh" "$env" POST "/rest/v1/rpc/$1" "$2"; }

# Listed before anything. An empty bucket is no slips; any other failure stops here, with nothing done.
errors=$(mktemp)
trap 'rm -f "$errors"' EXIT
if ! all=$(gcloud storage ls "gs://$P-closings/**" --project "$P" 2>"$errors"); then
  grep -q 'matched no objects' "$errors" || { cat "$errors" >&2; exit 1; }
  all=
fi

# One slip of each: every try left its own, and any of them says it had begun.
slips_of() { grep "/$1/.*\.json$" <<<"$all" | sort -t/ -k5,5 -u || true; }

failed=0
again() { # kind, the key its slip and its function call it by, the function that delays, the one that closes
  local kind=$1 key=$2 arg=$3 delay=$4 close=$5 slips= slip begun moved body result
  for slip in $(slips_of "$kind"); do
    slips+=$(gcloud storage cat "$slip" --project "$P" |
      jq -c --arg key "$key" --arg arg "$arg" '{($arg): .[$key], closed: ((.deletedFrom | sub("\\.[0-9]+Z$"; "Z") | fromdateiso8601) - 30 * 86400 | todateiso8601)}')$'\n'
  done
  begun=$(jq -sc --arg arg "$arg" '{begun: map(.[$arg])}' <<<"$slips")
  if [ "$go" != --yes ]; then
    echo "$kind that had begun, to be closed again: $begun"
    return
  fi
  moved=$(rpc "$delay" "$begun")
  echo "$kind given their 30 days again: $moved"
  while read -r body; do
    [ -n "$body" ] || continue
    # One that can't be closed is said, and the rest go on.
    if result=$(rpc "$close" "$body"); then echo "$body: $result"; else echo "FAILED $body: $result" >&2; failed=1; fi
  done <<<"$slips"
}

# Organisations first: an account can be alone in one.
go=${2:-}
again organisations orgId target_org delay_closings_after_restore close_again_after_restore
again accounts person person delay_account_closings_after_restore close_account_again_after_restore
[ "$go" = --yes ] || echo "Every other one closing would get its 30 days again. Nothing done: add --yes."
exit $failed
