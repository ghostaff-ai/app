#!/usr/bin/env bash
# Builds the image the emulators' machines start from (docs/plans/ongoing/android-emulator-for-agents.md): a temporary
# machine runs scripts/emulator-image/build.sh, its disk becomes the newest image of the family
# `android-emulator`, and the machine and the older images are deleted. About ten minutes. Never changed by hand: to
# change the image, change build.sh and run this again. A machine already running keeps the one it started from.
#
#   bash scripts/build-emulator-image.sh beta   # after scripts/setup-emulators.sh
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/env.sh "${1:-}"
[ -n "$EMULATORS_P" ] || { echo "$GHOSTAFF_ENV has no emulators yet: set EMULATORS_P in scripts/env.sh first" >&2; exit 2; }

ZONE="$R-b"
FAMILY=android-emulator
STAMP=$(date -u +%Y%m%d-%H%M%S)
VM="build-$FAMILY-$STAMP"
IMAGE="$FAMILY-$STAMP"
# What the machines are (EMULATOR in apps/engine/src/emulators.ts; apps/engine/test/emulators.test.ts compares them):
# the saved phone resumes only on the processor it was saved on.
MACHINE_TYPE=n2-standard-8
MIN_CPU_PLATFORM="Intel Ice Lake"
DISK_GB=40

g() { gcloud --project "$EMULATORS_P" --quiet "$@"; }
trap 'g compute instances delete "$VM" --zone "$ZONE" >/dev/null 2>&1 || true' EXIT

echo "== $VM: installs everything and saves the phone booted"
# Its own end too, should this script be killed. Not a run's machine (its label), so the tick leaves it alone.
g compute instances create "$VM" --zone "$ZONE" --machine-type "$MACHINE_TYPE" --min-cpu-platform "$MIN_CPU_PLATFORM" \
  --enable-nested-virtualization --subnet emulators --no-address --no-service-account --no-scopes \
  --image-family ubuntu-2404-lts-amd64 --image-project ubuntu-os-cloud --boot-disk-size "${DISK_GB}GB" --boot-disk-type pd-balanced \
  --max-run-duration 45m --instance-termination-action DELETE --labels ghostaff-emulator=build \
  --metadata emulator-secret=only-for-the-build-to-try-to-read \
  --metadata-from-file startup-script=scripts/emulator-image/build.sh,server=scripts/emulator-image/server.py >/dev/null

said=
for n in $(seq 180); do
  said=$(g compute instances get-serial-port-output "$VM" --zone "$ZONE" 2>/dev/null || true)
  ! grep -qE 'EMULATOR-IMAGE (done|failed)' <<<"$said" || break
  sleep 10
done
if ! grep -q 'EMULATOR-IMAGE done' <<<"$said"; then
  tail -60 <<<"$said" >&2
  echo "the image was not built: the lines above are the last $VM said" >&2
  exit 1
fi
g compute instances stop "$VM" --zone "$ZONE" >/dev/null

echo "== Image $IMAGE"
g compute images create "$IMAGE" --source-disk "$VM" --source-disk-zone "$ZONE" --family "$FAMILY" --storage-location "$R" >/dev/null
for old in $(g compute images list --no-standard-images --filter "family=$FAMILY AND name!=$IMAGE" --format 'value(name)'); do
  g compute images delete "$old" >/dev/null
  echo "$old deleted"
done
g compute images describe "$IMAGE" --format 'value(name,archiveSizeBytes.size())'
