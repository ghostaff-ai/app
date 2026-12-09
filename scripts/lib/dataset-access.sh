# Sourced. Gives one identity a role on one BigQuery dataset, through the dataset's access list:
# BigQuery's dataset-level IAM (`bq add-iam-policy-binding -d`) needs allowlisting we don't have.
# Safe to re-run: an entry already there is left alone.
#
#   dataset_access ghostaff-beta:usage READER org-…@ghostaff-tenants-beta.iam.gserviceaccount.com
dataset_access() {
  local dataset="$1" role="$2" email="$3" project="${1%%:*}" tmp
  tmp=$(mktemp)
  bq --project_id "$project" show --format=prettyjson --dataset "$dataset" 2>/dev/null >"$tmp"
  if jq -e --arg r "$role" --arg e "$email" '.access | any(.role == $r and .userByEmail == $e)' "$tmp" >/dev/null; then
    rm -f "$tmp"
    return
  fi
  jq --arg r "$role" --arg e "$email" '{access: (.access + [{role: $r, userByEmail: $e}])}' "$tmp" >"$tmp.new"
  bq --project_id "$project" update --source "$tmp.new" --dataset "$dataset" >/dev/null
  rm -f "$tmp" "$tmp.new"
}
