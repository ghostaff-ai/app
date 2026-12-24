#!/usr/bin/env bash
# Stops a deploy to an environment whose Auth has «Confirm email» off: with it off Supabase signs a new person up
# with a password session before it sends their code, and the database refuses those
# (20261223650000_no_password_sessions.sql), so nobody new could sign in. Reads only what Auth tells anyone.
#
#   bash scripts/check-auth-settings.sh beta|prod
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=scripts/env.sh
. scripts/env.sh "$1"
[ -n "$SUPABASE_ANON_KEY" ] || { echo "check-auth-settings: no SUPABASE_ANON_KEY for $1 in scripts/env.sh, so nothing can be checked" >&2; exit 1; }
off=$(curl -fsS --max-time 20 --retry 3 "$SUPABASE_URL/auth/v1/settings" -H "apikey: $SUPABASE_ANON_KEY" | jq -r '.mailer_autoconfirm')
if [ "$off" != false ]; then
  echo "check-auth-settings: «Confirm email» is off in $1 (mailer_autoconfirm: $off). Turn it on in Supabase's dashboard, with the code in its «Confirm signup» email (docs/plans/ongoing/environments.md)." >&2
  exit 1
fi
echo "check-auth-settings: «Confirm email» is on in $1"
