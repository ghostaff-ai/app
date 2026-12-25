#!/usr/bin/env bash
# One local stack per machine: every worktree shares the ghostaff-e2e emulator
# (scripts/e2e/android.sh, port 5560) and the local Supabase (project
# `ghostaff`), so a `db reset` or an e2e run in one worktree wipes another's
# run mid-flight. This runs a command holding a machine-wide lock on that stack;
# a second taker waits, saying who holds it, and gives up after a timeout.
#
#   bash scripts/lib/stack-lock.sh <label> <command> [args…]
#
# Re-entrant: the command runs with GHOSTAFF_STACK_LOCK set, and a take inside
# it (e2e seeding or resetting the database) runs at once. The lock is held by
# flock itself, not inherited by the command's children, so an emulator or a
# Gradle daemon left behind doesn't keep it.
#
#   STACK_LOCK_TIMEOUT  seconds to wait before giving up (default 3600)
#   STACK_LOCK_FILE     the lock (default /run/user/<uid>/ghostaff-local-stack.lock, or in /tmp where there is no such
#                       folder: never from the environment, or two sessions with different ones hold a lock each)
#
# Without util-linux flock (a Mac without `brew install flock`) it warns and
# runs unlocked. Órdago gives each agent its own slot instead
# (ordago-apps scripts/lib/agent-slots.sh); one stack and a lock is enough here.
set -euo pipefail

label=${1:-}
[[ -n "$label" && $# -ge 2 ]] || { sed -n '2,20p' "$0" >&2; exit 2; }
shift

[[ -z "${GHOSTAFF_STACK_LOCK:-}" ]] || exec "$@"

if ! command -v flock >/dev/null; then
  echo "stack-lock: no flock on this machine, running «${label}» without the local stack's lock" >&2
  exec "$@"
fi

dir=/run/user/$(id -u)
[[ -d $dir && -w $dir ]] || dir=/tmp
file=${STACK_LOCK_FILE:-$dir/ghostaff-local-stack.lock}
_stack_lock_holder="$file.holder"
timeout=${STACK_LOCK_TIMEOUT:-3600}
busy=75 # flock's exit code when the lock is taken (EX_TEMPFAIL)
export GHOSTAFF_STACK_LOCK="$label (pid $$, $PWD)"

# Under the lock: say who holds it, then become the command.
held() { printf '%s since %s\n' "$GHOSTAFF_STACK_LOCK" "$(date '+%H:%M:%S')" >"$_stack_lock_holder"; exec "$@"; }
export -f held
export _stack_lock_holder

set +e
flock -o -n -E "$busy" "$file" bash -c 'held "$@"' _ "$@"
code=$?
if [[ $code == "$busy" ]]; then
  echo "stack-lock: «${label}» is waiting for $(cat "$_stack_lock_holder" 2>/dev/null || echo 'another run'), which holds the local stack; giving up after ${timeout}s" >&2
  flock -o -w "$timeout" -E "$busy" "$file" bash -c 'held "$@"' _ "$@"
  code=$?
  [[ $code != "$busy" ]] ||
    echo "stack-lock: gave up on «${label}» after ${timeout}s; $(cat "$_stack_lock_holder" 2>/dev/null || echo 'another run') still holds the local stack (STACK_LOCK_TIMEOUT waits longer)" >&2
fi
exit "$code"
