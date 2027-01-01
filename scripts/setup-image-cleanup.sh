#!/usr/bin/env bash
# Deletes an environment's old engine and runner images by itself: Artifact Registry applies the rules in
# scripts/image-cleanup.json about once a day. Every deploy pushes an image and nothing else deletes one: 411 GB on
# the beta by 2027-01-01, EUR 18 that month. Kept, whatever else matches:
#
#   - the 3 newest builds (Álvaro, 2027-01-01): 9 versions, as a build pushes three (index, image, attestation)
#   - anything pushed in the last day
#   - the image tagged `live`, the one in use, which the deploy scripts move: a revert can leave an old one running
#
#   bash scripts/setup-image-cleanup.sh beta   # or prod
#
# What it deletes is gone for good; an older version is built again from its commit. Run by a person with owner
# rights on the project; safe to re-run. It replaces the repositories' cleanup rules, and stops before changing
# any if an image in use has no `live` tag (deploy first).
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/env.sh "${1:-}"

REPOS=(engine runner)
for repo in "${REPOS[@]}"; do
  gcloud artifacts docker images describe "$R-docker.pkg.dev/$P/$repo/$repo:live" --project "$P" >/dev/null 2>&1 ||
    { echo "::error::$repo in $P has no image tagged live: deploy it first. Nothing was changed." >&2; exit 1; }
done
for repo in "${REPOS[@]}"; do
  echo "== $repo: old images are deleted"
  gcloud artifacts repositories set-cleanup-policies "$repo" --project "$P" --location "$R" \
    --policy scripts/image-cleanup.json --no-dry-run --quiet >/dev/null
done
echo "Image cleanup on in $P; Artifact Registry takes about a day to apply it."
