#!/usr/bin/env bash
# The project of an environment's Android emulators (docs/plans/ongoing/android-emulator-for-agents.md): temporary
# machines the engine creates for one run and deletes (apps/engine/src/emulators.ts). A project of its own, so the
# engine's right to create machines reaches nothing else. Run by a person with owner rights and billing; safe to
# re-run, every step checks first.
#
#   bash scripts/setup-emulators.sh beta
#
# Then make the image the machines start from: bash scripts/build-emulator-image.sh beta
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/env.sh "${1:-}"
[ -n "$EMULATORS_P" ] || { echo "$GHOSTAFF_ENV has no emulators yet: set EMULATORS_P in scripts/env.sh first" >&2; exit 2; }

NETWORK=emulators
# Outside 10.128.0.0/9, the range of the main project's network, so that the two can be joined.
RANGE=10.64.0.0/24
ROLE=emulatorMachines
# What a release costs is about 1.20 €: this is far more than a normal month.
BUDGET_EUR=20

retry() { local n; for n in 1 2 3 4 5 6; do "$@" >/dev/null 2>&1 && return; sleep 5; done; "$@" >/dev/null; }
g() { gcloud --project "$EMULATORS_P" --quiet "$@"; }

echo "== Project $EMULATORS_P, on the same billing account as $P"
gcloud projects describe "$EMULATORS_P" >/dev/null 2>&1 || gcloud projects create "$EMULATORS_P" --name "Ghostaff emulators $GHOSTAFF_ENV"
BILLING=$(gcloud billing projects describe "$P" --format 'value(billingAccountName.basename())')
[ -n "$BILLING" ] || { echo "$P has no billing account to share" >&2; exit 1; }
[ "$(gcloud billing projects describe "$EMULATORS_P" --format 'value(billingAccountName.basename())')" = "$BILLING" ] ||
  gcloud billing projects link "$EMULATORS_P" --billing-account "$BILLING" >/dev/null

echo "== Budget: mail at 50%, 90% and 100% of $BUDGET_EUR € a month"
# Before any machine can exist. It warns, it stops nothing: the limits are the engine's and the machines' own.
retry g services enable billingbudgets.googleapis.com
NUMBER=$(gcloud projects describe "$EMULATORS_P" --format 'value(projectNumber)')
budgets() { gcloud billing budgets list --billing-account "$BILLING" --billing-project "$EMULATORS_P" --format 'value(displayName)'; }
for n in 1 2 3 4 5 6; do budgets >/dev/null 2>&1 && break; sleep 10; done
NAMES=$(budgets)
grep -qx "$EMULATORS_P" <<<"$NAMES" ||
  gcloud billing budgets create --billing-account "$BILLING" --billing-project "$EMULATORS_P" --display-name "$EMULATORS_P" \
    --budget-amount "${BUDGET_EUR}EUR" --filter-projects "projects/$NUMBER" \
    --threshold-rule percent=0.5 --threshold-rule percent=0.9 --threshold-rule percent=1.0 >/dev/null

echo "== Compute Engine, without the network Google makes with it"
g services enable compute.googleapis.com iam.googleapis.com
# It opens SSH and RDP to the internet. It takes a moment to show.
for n in 1 2 3 4 5 6; do g compute networks describe default >/dev/null 2>&1 && break; g compute networks describe "$NETWORK" >/dev/null 2>&1 && break; sleep 5; done
if g compute networks describe default >/dev/null 2>&1; then
  for rule in $(g compute firewall-rules list --filter 'network~/default$' --format 'value(name)'); do g compute firewall-rules delete "$rule" >/dev/null; done
  g compute networks delete default >/dev/null
fi

# Nor the editor's role Google gives the account it makes with it: no machine uses that account.
gcloud projects remove-iam-policy-binding "$EMULATORS_P" --member "serviceAccount:$NUMBER-compute@developer.gserviceaccount.com" \
  --role roles/editor --condition None >/dev/null 2>&1 || true

echo "== Network $NETWORK: out to the internet, the runs in by one port, nothing private"
g compute networks describe "$NETWORK" >/dev/null 2>&1 || g compute networks create "$NETWORK" --subnet-mode custom >/dev/null
g compute networks subnets describe "$NETWORK" --region "$R" >/dev/null 2>&1 ||
  g compute networks subnets create "$NETWORK" --network "$NETWORK" --region "$R" --range "$RANGE" >/dev/null
# With no other rule that allows it, nothing else comes in. An app under test needs the internet, never another machine of ours.
g compute firewall-rules describe no-private >/dev/null 2>&1 ||
  g compute firewall-rules create no-private --network "$NETWORK" --direction EGRESS --action DENY --rules all \
    --destination-ranges 10.0.0.0/8,172.16.0.0/12,192.168.0.0/16 --priority 1000 >/dev/null
# The runner's jobs reach a machine's door (scripts/emulator-image/server.py) from the main project's network.
RUNS=$(gcloud compute networks subnets describe default --region "$R" --project "$P" --format 'value(ipCidrRange)')
g compute firewall-rules describe runs-to-door >/dev/null 2>&1 ||
  g compute firewall-rules create runs-to-door --network "$NETWORK" --direction INGRESS --action ALLOW --rules tcp:8080 \
    --source-ranges "$RUNS" >/dev/null
# Joined both ways, or neither works. What a machine may reach is still no-private's to say.
g compute networks peerings list --network "$NETWORK" --format 'value(peerings[].name)' | grep -q "$P" ||
  g compute networks peerings create "$P" --network "$NETWORK" --peer-project "$P" --peer-network default >/dev/null
gcloud compute networks peerings list --network default --project "$P" --format 'value(peerings[].name)' | grep -q "$EMULATORS_P" ||
  gcloud compute networks peerings create "$EMULATORS_P" --network default --project "$P" \
    --peer-project "$EMULATORS_P" --peer-network "$NETWORK" >/dev/null
g compute routers describe "$NETWORK" --region "$R" >/dev/null 2>&1 || g compute routers create "$NETWORK" --network "$NETWORK" --region "$R" >/dev/null
g compute routers nats describe "$NETWORK" --router "$NETWORK" --region "$R" >/dev/null 2>&1 ||
  g compute routers nats create "$NETWORK" --router "$NETWORK" --region "$R" --auto-allocate-nat-external-ips --nat-all-subnet-ip-ranges >/dev/null

echo "== The engine creates, reads and deletes machines here, and nothing else"
# Not in it on purpose: a public address (subnetworks.useExternalIp), acting as a service account, changing a machine
# or an image, the network.
PERMISSIONS=compute.instances.create,compute.instances.delete,compute.instances.get,compute.instances.list
PERMISSIONS+=,compute.instances.setMetadata,compute.instances.setLabels,compute.disks.create,compute.images.useReadOnly
PERMISSIONS+=,compute.subnetworks.use,compute.zoneOperations.get
if g iam roles describe "$ROLE" >/dev/null 2>&1; then
  g iam roles update "$ROLE" --permissions "$PERMISSIONS" >/dev/null
else
  g iam roles create "$ROLE" --title "Emulator machines" --stage GA --permissions "$PERMISSIONS" >/dev/null
fi
retry gcloud projects add-iam-policy-binding "$EMULATORS_P" --member "serviceAccount:engine@$P.iam.gserviceaccount.com" \
  --role "projects/$EMULATORS_P/roles/$ROLE" --condition None

echo "== $EMULATORS_P set up. Now: bash scripts/build-emulator-image.sh $GHOSTAFF_ENV"
