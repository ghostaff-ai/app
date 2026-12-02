#!/usr/bin/env bash
# Puts one of the engine's own secrets in an environment's Secret Manager: those of Ghostaff's WhatsApp
# number and Instagram account (docs/plans/ongoing/whatsapp-instagram-channels.md). Run it by hand in a terminal:
#
#   bash scripts/engine-secret.sh beta meta-app-secret          # the Meta app's secret, both channels'
#   bash scripts/engine-secret.sh beta whatsapp-token           # the system user's permanent token
#   bash scripts/engine-secret.sh beta whatsapp-verify-token    # any long random text, also typed in Meta's webhook
#   bash scripts/engine-secret.sh beta instagram-channel-token  # the token of the app's Instagram configuration
#   bash scripts/engine-secret.sh beta instagram-verify-token   # any long random text, also typed in Meta's webhook
#
# The value is typed (or pasted) at the hidden prompt: it never goes on the command line, in a file or in
# a chat. Run again to rotate it. The engine reads it at start, so it takes effect with the next deploy
# (bash scripts/deploy-engine.sh beta|prod, or the next merge).
set -euo pipefail
cd "$(dirname "$0")/.."

source scripts/env.sh "${1:-}"

name=${2:-}
case "$name" in
  meta-app-secret | whatsapp-token | whatsapp-verify-token | instagram-channel-token | instagram-verify-token) ;;
  *)
    echo "usage: bash scripts/engine-secret.sh beta|prod meta-app-secret|whatsapp-token|whatsapp-verify-token|instagram-channel-token|instagram-verify-token" >&2
    exit 2
    ;;
esac

read -rsp "Value for $name (hidden): " value
echo
if [ -z "$value" ]; then
  echo "nothing typed: $name left as it was" >&2
  exit 2
fi

if ! gcloud secrets describe "$name" --project "$P" >/dev/null 2>&1; then
  gcloud secrets create "$name" --project "$P" --replication-policy user-managed --locations "$R" --labels kind=engine >/dev/null
fi
printf '%s' "$value" | gcloud secrets versions add "$name" --project "$P" --data-file=- >/dev/null
# Only the new version stays live.
latest=$(gcloud secrets versions list "$name" --project "$P" --filter state=ENABLED --sort-by ~createTime --format 'value(name.basename())' --limit 1)
for v in $(gcloud secrets versions list "$name" --project "$P" --filter state=ENABLED --format 'value(name.basename())'); do
  [ "$v" = "$latest" ] || gcloud secrets versions destroy "$v" --secret "$name" --project "$P" --quiet >/dev/null
done
echo "$name saved in $P. It takes effect with the engine's next deploy."
