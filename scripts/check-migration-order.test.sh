#!/usr/bin/env bash
# Tests scripts/check-migration-order.sh against throwaway git repos.
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/check-migration-order.sh"
failures=0
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

fail() { echo "FAIL: $1" >&2; failures=$((failures + 1)); }

# A repo whose develop has two migrations, and a branch cut from it.
fresh() {
  repo="$work/$1"
  git init -q -b develop "$repo"
  g() { git -C "$repo" -c user.name=t -c user.email=t@t -c commit.gpgsign=false "$@"; }
  add 20261101000000_one.sql 20261102000000_two.sql
  g checkout -q -b feature
}
add() { # files..., committed on the current branch
  mkdir -p "$repo/supabase/migrations"
  for f in "$@"; do echo "select 1;" >"$repo/supabase/migrations/$f"; done
  g add -A && g commit -qm "add $*"
}
on() { g checkout -q "$1"; }
run() { (cd "$repo" && bash "$script" "$@") >"$work/out" 2>&1; }

# Passes: a branch adding a migration after develop's newest.
fresh later
add 20261103000000_three.sql
run develop feature || fail "a later migration is refused: $(cat "$work/out")"

# Passes: a branch with no migrations at all.
fresh none
echo x >"$repo/README"; g add -A; g commit -qm readme
run develop feature || fail "a branch without migrations is refused: $(cat "$work/out")"

# Fails: develop moved past the branch's migration after it was cut.
fresh overtaken
add 20261103000000_mine.sql
on develop; add 20261104000000_theirs.sql; on feature
if run develop feature; then
  fail "a migration older than develop's newest passes"
else
  grep -q "20261103000000_mine.sql" "$work/out" || fail "the message does not name the file: $(cat "$work/out")"
  grep -q "20261104000000_theirs.sql" "$work/out" || fail "the message does not name develop's newest"
  grep -q "Rename it to 20261104000001_mine.sql" "$work/out" || fail "the message does not give the next free version: $(cat "$work/out")"
fi

# Fails: the same version as develop's newest.
fresh same
add 20261102000000_clash.sql
run develop feature && fail "a migration with develop's newest version passes"
grep -q "20261102000000_clash.sql" "$work/out" || fail "a clash with develop's newest is not named"

# Fails: two added migrations sharing a version (both after develop's newest).
fresh twins
add 20261105000000_a.sql 20261105000000_b.sql
if run develop feature; then
  fail "two migrations sharing a version pass"
else
  grep -q "also used by" "$work/out" || fail "the duplicate is not reported: $(cat "$work/out")"
fi

# Passes: the merge result as CI and pr:land see it, base HEAD^1, nothing newer on develop.
fresh merged
add 20261103000000_three.sql
on develop; g merge -q --no-ff --no-edit feature
run 'HEAD^1' HEAD || fail "a merge commit of an in-order branch is refused: $(cat "$work/out")"

# Fails: the merge result when develop had moved past the branch.
fresh merged-late
add 20261103000000_mine.sql
on develop; add 20261104000000_theirs.sql; g merge -q --no-ff --no-edit feature
run 'HEAD^1' HEAD && fail "a merge commit of an overtaken branch passes"

# Defaults: origin/develop..HEAD.
fresh defaults
add 20261101500000_old.sql
g update-ref refs/remotes/origin/develop develop
run && fail "the defaults (origin/develop, HEAD) do not catch an old migration"

# Two overtaken migrations get two different suggestions.
fresh two-late
add 20261101100000_a.sql 20261101200000_b.sql
run develop feature && fail "two old migrations pass"
grep -q "Rename it to 20261102000001_a.sql" "$work/out" && grep -q "Rename it to 20261102000002_b.sql" "$work/out" ||
  fail "two old migrations are not given distinct next versions: $(cat "$work/out")"

# Exit 2: a ref git does not have.
fresh missing
rc=0
run nope feature || rc=$?
[ "$rc" = 2 ] || fail "an unknown ref exits $rc, not 2"

((failures == 0)) && echo "check-migration-order: all tests pass"
exit "$failures"
