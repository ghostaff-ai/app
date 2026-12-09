#!/usr/bin/env bash
# Lets one Google Cloud identity read an environment's usage data (docs/plans/ongoing/usage-data.md):
# reader on the dataset `usage` and nothing else there, and job user on the project, where its
# queries are billed. For organisation Ghostaff's own account, so its agents read it as any
# customer's agents read their data («Ghostaff uses Ghostaff»). Safe to re-run.
#
#   bash scripts/usage-reader.sh beta org-<24 hex>@ghostaff-tenants-beta.iam.gserviceaccount.com
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/env.sh "${1:-}"
member="${2:?the service account that reads, e.g. org-…@ghostaff-tenants-$GHOSTAFF_ENV.iam.gserviceaccount.com}"
[[ "$member" == *@*.iam.gserviceaccount.com ]] || { echo "not a service account: $member" >&2; exit 1; }

source scripts/lib/dataset-access.sh
dataset_access "$P:usage" READER "$member"
gcloud projects add-iam-policy-binding "$P" --member "serviceAccount:$member" --role roles/bigquery.jobUser --condition None >/dev/null
echo "$member reads $P:usage, its queries billed to $P"
