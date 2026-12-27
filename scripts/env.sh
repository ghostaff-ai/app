# Each environment's values, for the setup and deploy scripts (docs/plans/ongoing/environments.md).
# Sourced, never run:
#
#   source scripts/env.sh beta   # or prod
#
# Beta is Google Cloud project ghostaff-beta with Supabase ghostaff-beta, deployed from `develop`;
# production is ghostaff-prod with Supabase ghostaff-prod, deployed from `main`. Everything here is
# public: names, numbers and ids. Secrets live in each project's Secret Manager.

case "${1:-}" in
  beta)
    export P=ghostaff-beta PROJECT_NUMBER=1002624835789
    export SUPABASE_REF=rggvcvnstbitbdptiwtk DEPLOY_BRANCH=develop
    # The web app at ghostaff.ai/app runs on beta until production is up (desktop-web.md, step 3).
    export APP_RETURN_ORIGINS=https://ghostaff.ai
    # Ghostaff's WhatsApp number and Instagram account (whatsapp-instagram-channels.md), all public: on
    # beta, Meta's test number (WhatsApp Business account 2855519744864340) and @ghostaff.ai, in the Meta
    # app «Ghostaff» 2220798145138492 of the Órdago portfolio.
    export WHATSAPP_PHONE_NUMBER_ID="1538276889366674" WHATSAPP_NUMBER="+15556432680"
    export INSTAGRAM_ACCOUNT_ID="17841457569222513" INSTAGRAM_USERNAME="ghostaff.ai"
    # The BigQuery dataset the engine exports usage to (usage-data.md), made by setup-env.sh.
    export USAGE_DATASET=usage
    # Turns on the deletion for good of organisations closed 30 days ago (apps/engine/src/purge.ts): the bucket
    # `$P-closings` that setup-env.sh makes. Empty: they stay closed and nothing is deleted. A founder's to turn on:
    # on here since 2026-12-24 (Álvaro).
    export CLOSINGS_BUCKET="$P-closings"
    # Temporary machines with an Android emulator, in a project of their own where the engine creates and
    # deletes machines and nothing else (setup-emulators.sh).
    export EMULATORS_P=ghostaff-emulators-beta
    # Agents whose long jobs may run on an AI key, on our own harness (own-harness.md, step 4), by id and spaced.
    # All its jobs then run there, timetabled ones too. Órdago's, in this order: Comunidad (a player's report starts it;
    # if that run fails, the report goes to people as it came: startOnEvents, runner.ts), Producto and Finanzas. They
    # run there while the key has credit, and on the Claude subscriptions once it is spent (runResume.ts). La Mesa,
    # Productor and Legal left on 2026-12-17, until our harness searches the web and has made an audio.
    export HARNESS_TRIAL_AGENTS="7cefe08a-87fb-4484-9dde-fa6e2a45b2d8 8b953cdb-248c-4b36-a15d-956340f1253f ddcd8119-8320-4e14-b41f-3fbd32f0ffb6"
    # Those of the trial whose jobs may search the web, at USD 0.01 a search (own-harness.md, «Web search on our loop»).
    # None yet: Producto is in the trial with WebSearch in its definition, and would start searching by itself.
    export HARNESS_WEB_AGENTS=
    # Single jobs tried on our harness and the web while the rest of their agent's stay where they are, spaced:
    # <agent id>:<sha256 of the wait's note, whole> (apps/engine/src/runner.ts isTrialRun). Read-only, on the key with the
    # monthly credit, and said in no chat. Productor's web search trial used it (own-harness.md); empty it after each one.
    export HARNESS_TRIAL_RUNS=
    # The organisations whose people's corrections become lessons their agents keep (apps/engine/src/lessons.ts): slugs
    # or ids separated by spaces, or `all`; empty is off. On since Álvaro read the test lessons (2026-12-16).
    export LESSON_REVIEWS="ghostaff ordago"
    # Agents whose chats, chat files and runs' texts are deleted after 90 days (apps/engine/src/wordsExpire.ts), by id and
    # spaced; empty is none. Órdago's Comunidad, which reads what players write: Órdago's privacy page promises them the
    # 90 days, so it leaves this list only when that page changes. An agent made again has another id.
    export WORDS_EXPIRE_AGENTS="7cefe08a-87fb-4484-9dde-fa6e2a45b2d8"
    # The organisation whose Dirección hears of each «Cuéntanos tu empresa» sent from ghostaff.ai (apps/engine/src/leads.ts),
    # by slug: the founders' own space. Empty turns POST /leads off.
    export LEADS_ORG=ghostaff
    # The organisation whose Dirección hears that people reported agents' messages (apps/engine/src/messageReports.ts), by
    # slug: the founders' own space. Empty: they are kept, and the tick logs an error while one waits.
    export REPORTS_ORG=ghostaff
    # Public by design: the apikey the phones and the live view's channel send. The same value as the GitHub variable
    # SUPABASE_ANON_KEY_BETA (project ghostaff-beta, rggvcvnstbitbdptiwtk, Settings, API Keys, Legacy, anon).
    export SUPABASE_ANON_KEY="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJnZ3Zjdm5zdGJpdGJkcHRpd3RrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ0ODMxNjYsImV4cCI6MjExMDA1OTE2Nn0.MebloerEqbaiSUMuQZKeHziV32CSq6YoDx6N2myvTs0"
    ;;
  prod)
    export P=ghostaff-prod PROJECT_NUMBER=664656500315
    export SUPABASE_REF=krhhndjjqmmkzjmwwazv DEPLOY_BRANCH=main
    export APP_RETURN_ORIGINS=
    # Ghostaff's own number and account, once Meta has verified the business and reviewed the app.
    export WHATSAPP_PHONE_NUMBER_ID="" WHATSAPP_NUMBER=""
    export INSTAGRAM_ACCOUNT_ID="" INSTAGRAM_USERNAME=""
    # Empty until `setup-env.sh prod` has made the dataset: then `usage`, as on beta.
    export USAGE_DATASET=
    # As on beta: empty deletes nothing.
    export CLOSINGS_BUCKET=
    # None yet: beta first (android-emulator-for-agents.md).
    export EMULATORS_P=
    export HARNESS_TRIAL_AGENTS=
    export HARNESS_WEB_AGENTS=
    export HARNESS_TRIAL_RUNS=
    # Off: beta first (learning-from-finished-work.md).
    export LESSON_REVIEWS=
    # Comunidad is on beta only. Before it moves here, its id here (20261227100000_agent_words_expire.sql).
    export WORDS_EXPIRE_AGENTS=
    # Off: the site posts to beta, where the founders' space is, while production is paused.
    export LEADS_ORG=
    # Before production opens to anyone: the founders' space there (public-release.md, item 7).
    export REPORTS_ORG=
    # Public by design, as on beta. The same value as EAS's `production` SUPABASE_ANON_KEY_PROD (project ghostaff-prod,
    # Settings, API Keys, Legacy, anon).
    export SUPABASE_ANON_KEY="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtyaGhuZGpqcW1ta3pqbXd3YXp2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTUzMzY5ODMsImV4cCI6MjExMDkxMjk4M30.RLoF4eqv9JAjPBm9iSfCrkBDTK4OwtyQtEx3sdZJrDE"
    ;;
  *)
    echo "usage: source scripts/env.sh beta|prod (got '${1:-}')" >&2
    exit 2
    ;;
esac

export GHOSTAFF_ENV=$1
# Customers' Google Cloud: one service account per organisation, in a project of its own where the
# engine administers service accounts and nothing else (docs/architecture.md, «A customer's Google Cloud»).
export TENANTS_P="ghostaff-tenants-$1"
export R=europe-west1
export SUPABASE_URL="https://$SUPABASE_REF.supabase.co"
# Cloud Run's deterministic URL for a service named `engine`, known before the first deploy.
export ENGINE_URL="https://engine-$PROJECT_NUMBER.$R.run.app"
# CI signs in through this provider, which accepts only ghostaff-ai/app on DEPLOY_BRANCH.
export WIF_PROVIDER="projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/ghostaff-app"
export DEPLOYER_SA="deployer@$P.iam.gserviceaccount.com"
# Push notifications on Android: Firebase Cloud Messaging in the environment's own project.
export FIREBASE_PROJECT="$P"

# One set of apps for both environments (decision 2); only their secrets are copied into each project.
# Google connectors: OAuth client «Ghostaff Conectores» in ghostaff-prod.
export GOOGLE_CONNECTORS_CLIENT_ID="664656500315-q4c4jl16qgq43r046qiujnf7b3oncsd9.apps.googleusercontent.com"
# The record connector: GitHub App «Ghostaff Registro» (created 2026-11-21).
export GITHUB_APP_ID="5864166"
# Instagram and TikTok: our own apps on each platform. Empty until they exist.
export INSTAGRAM_APP_ID=""
export TIKTOK_CLIENT_KEY=""

# On a laptop, the gcloud configuration signed in as ghostaff.ai@gmail.com, `ghostaff` on Álvaro's machine and
# `ghostaff-prod` on Jaime's; in CI, whatever the auth step set up.
if [ -z "${CI:-}" ] && [ -z "${CLOUDSDK_ACTIVE_CONFIG_NAME:-}" ]; then
  if [ -f "${CLOUDSDK_CONFIG:-$HOME/.config/gcloud}/configurations/config_ghostaff" ]; then
    export CLOUDSDK_ACTIVE_CONFIG_NAME=ghostaff
  else
    export CLOUDSDK_ACTIVE_CONFIG_NAME=ghostaff-prod
  fi
fi
