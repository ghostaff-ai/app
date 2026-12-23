#!/usr/bin/env bash
# After an environment's database is restored from a backup, so that nothing is deleted that shouldn't be, and what had
# begun to be is again (apps/engine/src/purge.ts). By the slips kept outside the database, it
# 1. gives its 30 days again to every organisation closing in the backup that has no slip: its owner may have brought it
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

slips=
for slip in $(slips_of organisations); do
  slips+=$(gcloud storage cat "$slip" --project "$P" |
    jq -c '{target_org: .orgId, closed: ((.deletedFrom | sub("\\.[0-9]+Z$"; "Z") | fromdateiso8601) - 30 * 86400 | todateiso8601)}')$'\n'
done
begun=$(jq -sc '{begun: map(.target_org)}' <<<"$slips")

if [ "${2:-}" != --yes ]; then
  echo "Had begun, to be closed again: $begun"
  echo "Every other one closing would get its 30 days again. Nothing done: add --yes."
  exit 0
fi

moved=$(rpc delay_closings_after_restore "$begun")
echo "Given their 30 days again: $moved"
failed=0
while read -r body; do
  [ -n "$body" ] || continue
  # One that can't be closed is said, and the rest go on.
  if result=$(rpc close_again_after_restore "$body"); then echo "$body: $result"; else echo "FAILED $body: $result" >&2; failed=1; fi
done <<<"$slips"
exit $failed
