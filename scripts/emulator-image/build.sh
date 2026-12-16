#!/usr/bin/env bash
# Runs once as root on the machine that becomes the emulators' image (scripts/build-emulator-image.sh gives it as its
# startup script): installs one pinned emulator, its phone and Maestro, boots the phone once and saves it booted.
# Everything downloaded is pinned and checked. What it says goes to the serial port, its verdict last, where
# build-emulator-image.sh waits for it and stops the machine.
set -euo pipefail
exec 2>&1
trap 'echo "EMULATOR-IMAGE failed"' EXIT

EMULATOR_BUILD=15917651 # 37.1.11: the next ones leak a thread each time an app closes
EMULATOR_SHA256=95771e0ae431897b2a4bd2d97fa095f29a8b0624a7b216baf529f9306161c266
TOOLS_BUILD=13114758
TOOLS_SHA256=7ec965280a073311c339e571cd5de778b9975026cfcbe79f2b1cdcb1e15317ee
MAESTRO_VERSION=2.14.0
MAESTRO_SHA256=8ec4d45b57d8fe1cabac5063fba93fe8badd1b0768a01918be2c192b28b96500
PHONE='system-images;android-33;google_apis;x86_64'

H=/opt/emulator
fetch() { # url sha256 file
  curl -fsSL --retry 5 --retry-all-errors -o "$3" "$1"
  echo "$2  $3" | sha256sum -c --quiet
}

echo "EMULATOR-IMAGE packages"
export DEBIAN_FRONTEND=noninteractive
# The NAT may take a moment to let the machine out.
for n in $(seq 20); do apt-get update -q >/dev/null 2>&1 && break; sleep 5; done
apt-get -o DPkg::Lock::Timeout=300 install -yq --no-install-recommends openjdk-17-jre-headless unzip libpulse0 libgl1 libnss3 libxcomposite1 libxcursor1 \
  libxi6 libxtst6 libasound2t64 libxkbfile1 libx11-xcb1 python3 iptables >/dev/null
# A machine lives three hours at most: nothing updates itself while it is used.
systemctl disable --now unattended-upgrades apt-daily.timer apt-daily-upgrade.timer snapd.socket snapd 2>/dev/null || true

echo "EMULATOR-IMAGE emulator, phone and Maestro"
useradd --system --create-home --home-dir /var/lib/door --shell /usr/sbin/nologin door
useradd --system --create-home --home-dir "$H" --shell /usr/sbin/nologin --groups kvm emulator
D=$(mktemp -d)
fetch "https://dl.google.com/android/repository/commandlinetools-linux-${TOOLS_BUILD}_latest.zip" "$TOOLS_SHA256" "$D/tools.zip"
fetch "https://dl.google.com/android/repository/emulator-linux_x64-${EMULATOR_BUILD}.zip" "$EMULATOR_SHA256" "$D/emulator.zip"
fetch "https://github.com/mobile-dev-inc/maestro/releases/download/cli-${MAESTRO_VERSION}/maestro.zip" "$MAESTRO_SHA256" "$D/maestro.zip"
mkdir -p "$H/sdk/cmdline-tools"
unzip -q "$D/tools.zip" -d "$H/sdk/cmdline-tools" && mv "$H/sdk/cmdline-tools/cmdline-tools" "$H/sdk/cmdline-tools/latest"
unzip -q "$D/emulator.zip" -d "$H/pinned"
unzip -q "$D/maestro.zip" -d "$H"
rm -rf "$D"
cat >/etc/profile.d/emulator.sh <<E
export ANDROID_HOME=$H/sdk ANDROID_SDK_ROOT=$H/sdk ANDROID_AVD_HOME=$H/avd MAESTRO_CLI_NO_ANALYTICS=1
export PATH=$H/pinned/emulator:$H/sdk/platform-tools:$H/sdk/cmdline-tools/latest/bin:$H/maestro/bin:\$PATH
E
. /etc/profile.d/emulator.sh
(yes || true) | sdkmanager --licenses >/dev/null 2>&1 || true
sdkmanager --install "$PHONE" platform-tools >/dev/null
mkdir -p "$ANDROID_AVD_HOME"
avdmanager create avd --force -n phone --package "$PHONE" --device pixel_6 <<<no >/dev/null
printf '%s\n' hw.cpu.ncore=4 hw.ramSize=4096M hw.heapSize=1024M >>"$ANDROID_AVD_HOME/phone.avd/config.ini"

# What every machine runs at boot, and this one to save the phone booted: the same flags, or the snapshot is refused.
cat >"$H/run-emulator" <<'E'
#!/usr/bin/env bash
# run-emulator [flags]: the phone, in the foreground.
. /etc/profile.d/emulator.sh
exec emulator -port 5554 -avd phone -no-window -gpu swiftshader_indirect -noaudio -no-boot-anim -camera-back none "$@"
E
cat >"$H/wait-for-phone" <<'E'
#!/usr/bin/env bash
# wait-for-phone <seconds>: until Android has booted; fails past that.
. /etc/profile.d/emulator.sh
end=$((SECONDS + $1))
until [ "$(timeout 10 adb -s emulator-5554 shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; do
  [ "$SECONDS" -lt "$end" ] || exit 1
  sleep 1
done
E
# The phone's door for its run (server.py), and the machine's secret, which root asks of Google for it.
mkdir -p /opt/door # root's: the phone's user changes nothing in it
curl -fsS -H "Metadata-Flavor: Google" -o /opt/door/server.py http://metadata.google.internal/computeMetadata/v1/instance/attributes/server
cat >/opt/door/before-door <<'E'
#!/usr/bin/env bash
# before-door: as root. Keeps the secret where only root reads it, and closes Google's metadata to the phone and to
# Maestro, so that neither an app nor a script of the agent's can ask for it. Names still resolve: only its web port
# is closed.
set -euo pipefail
for user in emulator door; do
  rule=(OUTPUT -d 169.254.169.254 -p tcp --dport 80 -m owner --uid-owner "$user" -j REJECT)
  iptables -C "${rule[@]}" 2>/dev/null || iptables -A "${rule[@]}"
done
umask 077
mkdir -p /run/door
curl -fsS --retry 10 --retry-all-errors -H "Metadata-Flavor: Google" -o /run/door/secret \
  http://metadata.google.internal/computeMetadata/v1/instance/attributes/emulator-secret
E
chmod 755 "$H" "$H/run-emulator" "$H/wait-for-phone" /opt/door/before-door
chown -R emulator:emulator "$H"

echo "EMULATOR-IMAGE first boot of the phone"
as_phone() { runuser -u emulator -- env HOME="$H" "$@"; }
ad() { as_phone "$H/sdk/platform-tools/adb" -s emulator-5554 "$@"; }
start() { # log flags…
  as_phone "$H/run-emulator" "${@:2}" >"$1" 2>&1 &
  PHONE_PID=$!
  as_phone "$H/wait-for-phone" 600 || { tail -40 "$1"; return 1; }
}
stop() {
  ad emu kill || true
  for n in $(seq 90); do kill -0 "$PHONE_PID" 2>/dev/null || return 0; sleep 2; done
  return 1
}
start /var/log/emulator-first.log -no-snapshot-load
for key in window_animation_scale transition_animation_scale animator_duration_scale; do ad shell settings put global "$key" 0.0; done
ad shell settings put global hide_error_dialogs 1
# Android goes on working for a while after it says it has booted; saved quiet, it starts quiet.
sleep 60
# Closing it saves it.
stop
# The console's password, made by that first boot: without it the door could not put the phone back.
install -m 600 -o door -g door "$H/.emulator_console_auth_token" /var/lib/door/.emulator_console_auth_token

echo "EMULATOR-IMAGE second boot, which must be from the saved one"
start /var/log/emulator-second.log -no-snapshot-save
stop
grep -a snapshot /var/log/emulator-second.log
grep -qa "Loading snapshot" /var/log/emulator-second.log
! grep -qaE "Failed to load snapshot|cold boot" /var/log/emulator-second.log || exit 1
rm -rf "$ANDROID_AVD_HOME"/phone.avd/*.lock

cat >/etc/systemd/system/emulator.service <<E
[Unit]
Description=The phone, from its saved boot
After=network-online.target
Wants=network-online.target

[Service]
User=emulator
Environment=HOME=$H
ExecStart=$H/run-emulator -no-snapshot-save
ExecStartPost=$H/wait-for-phone 600
ExecStartPost=+/bin/sh -c 'echo "EMULATOR ready after \$(cut -d" " -f1 /proc/uptime) s" >/dev/console'
TimeoutStartSec=660
Restart=on-failure

[Install]
WantedBy=multi-user.target
E
systemctl daemon-reload
cat >/etc/systemd/system/door.service <<E
[Unit]
Description=The phone's door for its run
After=network-online.target
Wants=network-online.target

[Service]
# Root only until it has read the secret (server.py, become).
Environment=EMULATOR_DOOR_USER=door HOME=/var/lib/door EMULATOR_SECRET_FILE=/run/door/secret EMULATOR_FLOWS=/var/lib/door/flows
WorkingDirectory=/var/lib/door
ExecStartPre=/opt/door/before-door
ExecStart=/bin/bash -c '. /etc/profile.d/emulator.sh && exec python3 /opt/door/server.py'
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
E
systemctl daemon-reload
systemctl enable emulator.service door.service

echo "EMULATOR-IMAGE nobody but root reads the machine's secret"
/opt/door/before-door
secret_of() { runuser -u "$1" -- curl -fsS -m 10 -H "Metadata-Flavor: Google" \
  http://metadata.google.internal/computeMetadata/v1/instance/attributes/emulator-secret; }
secret_of root >/dev/null
[ -s /run/door/secret ]
for user in emulator door; do
  if secret_of "$user" || runuser -u "$user" -- cat /run/door/secret; then echo "$user reads the secret"; exit 1; fi
done

# Nobody signs in to a machine: no SSH, no keys taken from Google's metadata.
systemctl disable --now ssh.socket ssh.service 2>/dev/null || true
systemctl mask ssh.socket ssh.service
apt-get clean
fstrim / || true
sync
trap - EXIT
echo "EMULATOR-IMAGE done"
