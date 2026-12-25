#!/usr/bin/env bash
# Tests scripts/lib/stack-lock.sh against a lock file of its own.
set -euo pipefail

lock="$(dirname "$0")/stack-lock.sh"
dir="$(mktemp -d)"
export STACK_LOCK_FILE="$dir/stack.lock"
unset GHOSTAFF_STACK_LOCK
failures=0
pids=()

fail() { echo "FAIL: $1" >&2; failures=$((failures + 1)); }
cleanup() { for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done; rm -rf "$dir"; }
trap cleanup EXIT

# Holds the lock as <label> until $dir/<label>.go exists; $dir/<label>.held says it has it.
hold() {
  bash "$lock" "$1" bash -c 'touch "$1.held"; until [[ -e "$1.go" ]]; do sleep 0.05; done' _ "$dir/$1" &
  pids+=($!)
  for _ in $(seq 100); do [[ -e "$dir/$1.held" ]] && return; sleep 0.05; done
  echo "the holder $1 never got the lock" >&2; exit 1
}

# Runs the command and passes its exit code through.
[[ "$(bash "$lock" plain echo hi)" == hi ]] || fail "the command's output is lost"
set +e; bash "$lock" plain bash -c 'exit 7'; code=$?; set -e
[[ $code == 7 ]] || fail "the command's exit code is not passed through (got $code)"

# A second taker waits, names the holder, and gives up after the timeout.
hold first
set +e; out="$(STACK_LOCK_TIMEOUT=1 bash "$lock" second true 2>&1)"; code=$?; set -e
[[ $code != 0 ]] || fail "a taker does not give up while another holds the lock"
grep -q "first" <<<"$out" || fail "the wait message does not name the holder ($out)"
grep -q "since" <<<"$out" || fail "the wait message does not say since when ($out)"

# Re-entrant: inside a held lock, a nested take runs at once (e2e resetting the db).
set +e; STACK_LOCK_TIMEOUT=1 GHOSTAFF_STACK_LOCK="first" bash "$lock" nested true; code=$?; set -e
[[ $code == 0 ]] || fail "a nested take inside the holder's tree waits on itself"
touch "$dir/first.go"; wait "${pids[-1]}"
out="$(STACK_LOCK_TIMEOUT=2 bash "$lock" outer bash -c 'STACK_LOCK_TIMEOUT=1 bash "$1" inner echo inner-ran' _ "$lock" 2>&1)" ||
  fail "a nested take through the script deadlocks ($out)"
[[ "$out" == *inner-ran* ]] || fail "the nested command did not run ($out)"

# A waiter proceeds once the holder lets go.
hold third
(sleep 0.5; touch "$dir/third.go") &
pids+=($!)
out="$(STACK_LOCK_TIMEOUT=10 bash "$lock" fourth echo fourth-ran 2>&1)" || fail "a waiter does not get the lock once it is free ($out)"
[[ "$out" == *fourth-ran* ]] || fail "the waiter's command did not run ($out)"
grep -q "third" <<<"$out" || fail "the waiter did not say whom it waited for ($out)"

# A background process the holder leaves behind (an emulator, a Gradle daemon) does not keep the lock.
bash "$lock" spawner bash -c 'sleep 30 >/dev/null 2>&1 & echo $! >"$1"' _ "$dir/orphan.pid"
pids+=("$(cat "$dir/orphan.pid")")
STACK_LOCK_TIMEOUT=1 bash "$lock" after true 2>/dev/null || fail "a leftover child of the holder keeps the lock"

# Every session takes the same lock, whatever its environment says. A stand-in flock names the file and takes nothing.
mkdir "$dir/bin"
printf '#!/bin/sh\nfor a; do case "$a" in *.lock) echo "$a"; exit 0;; esac; done\n' >"$dir/bin/flock"
chmod +x "$dir/bin/flock"
taken() { env -u STACK_LOCK_FILE -u XDG_RUNTIME_DIR -u TMPDIR PATH="$dir/bin:$PATH" "$@" bash "$lock" which true; }
plain="$(taken)"
[[ "$plain" == /*/ghostaff-local-stack.lock ]] || fail "no lock is named by default ($plain)"
[[ "$(taken XDG_RUNTIME_DIR="$dir")" == "$plain" ]] || fail "XDG_RUNTIME_DIR changes the lock"
[[ "$(taken TMPDIR="$dir")" == "$plain" ]] || fail "TMPDIR changes the lock"

# No command is a usage error.
bash "$lock" label 2>/dev/null && fail "a missing command is accepted"

((failures == 0)) && echo "stack-lock: all tests pass"
exit "$failures"
