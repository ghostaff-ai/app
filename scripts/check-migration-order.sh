#!/usr/bin/env bash
# Fails when a branch adds a migration that `supabase db push` would refuse.
#
#   bash scripts/check-migration-order.sh [base-ref] [head-ref]   (default: origin/develop HEAD)
#
# Supabase applies migrations in version order (the digits before the first `_`)
# and refuses to insert one older than the newest the database already has:
# «Found local migration files to be inserted before the last migration on remote
# database». Every beta deploy stopped there when a branch cut before a newer
# migration landed kept its older timestamp. So, for each migration the branch
# adds (in head-ref, in neither the merge base nor base-ref):
#
#   - its version must be greater than the newest version on base-ref;
#   - and no two migrations in head-ref may share a version.
#
# The message names each file and the next free version to rename it to.
#
# CI and pr:land's integration check run it on a merge commit with base-ref
# HEAD^1 (the base branch's tip), so a checkout two commits deep is enough.
#
# Exit codes: 0 in order; 1 out of order or duplicated; 2 could not run
# (a ref git doesn't have, no merge base in a shallow clone).
set -euo pipefail

base="${1:-origin/develop}"
head="${2:-HEAD}"
dir="supabase/migrations"

cannot_run() { echo "check-migration-order: $*" >&2; exit 2; }

for ref in "$base" "$head"; do
  git rev-parse --verify --quiet "$ref^{commit}" >/dev/null || cannot_run "git has no commit '$ref' (fetch it first)"
done
merge_base="$(git merge-base "$base" "$head")" ||
  cannot_run "'$base' and '$head' share no merge base here (a shallow clone? fetch more history)"

# The migration file names at a ref, one per line, versioned ones only.
migrations_at() {
  git ls-tree --name-only "$1" "$dir/" | sed "s|^$dir/||" | grep -E '^[0-9]+_.*\.sql$' || true
}
version_of() { echo "${1%%_*}"; }

base_files="$(migrations_at "$base")"
head_files="$(migrations_at "$head")"
known_files="$( (migrations_at "$merge_base"; echo "$base_files") | sort -u)"
added="$(comm -23 <(echo "$head_files" | sed '/^$/d' | sort -u) <(echo "$known_files" | sed '/^$/d'))"

# Versions are 14 digits (YYYYMMDDHHMMSS by convention, not by rule): bash's
# 64-bit arithmetic compares them exactly.
newest_base="" newest_base_file=""
while IFS= read -r f; do
  [ -n "$f" ] || continue
  v="$(version_of "$f")"
  if [ -z "$newest_base" ] || ((10#$v > 10#$newest_base)); then
    newest_base="$v" newest_base_file="$f"
  fi
done <<<"$base_files"

# The next free version: one past everything either side has.
highest="0"
while IFS= read -r f; do
  [ -n "$f" ] || continue
  v="$(version_of "$f")"
  if ((10#$v > 10#$highest)); then highest="$v"; fi
done < <(printf '%s\n%s\n' "$base_files" "$head_files")
# Sets $next to the next free version (no subshell, so each problem gets its own).
next_free() { highest="$((10#$highest + 1))"; next="$highest"; }

problems=0
report() { echo "::error file=$dir/$1::$dir/$1: $2" >&2; problems=$((problems + 1)); }

# Out of order: added, yet not after the base branch's newest.
while IFS= read -r f; do
  [ -n "$f" ] && [ -n "$newest_base" ] || continue
  v="$(version_of "$f")"
  if ((10#$v <= 10#$newest_base)); then
    next_free
    reported+="$f "
    report "$f" "version $v is not after $base's newest migration, $newest_base_file. supabase db push would refuse it. Rename it to ${next}_${f#*_}"
  fi
done <<<"$added"

# Duplicates: an added file sharing its version with any other file in head
# (one already reported as out of order is not reported twice).
reported=""
dupes="$(echo "$head_files" | sed '/^$/d' | sed 's/_.*//' | sort | uniq -d)"
for v in $dupes; do
  files="$(echo "$head_files" | grep "^${v}_" | tr '\n' ' ')"
  for f in $files; do
    if echo "$added" | grep -qxF "$f" && [[ " $reported" != *" $f "* ]]; then
      next_free
      report "$f" "version $v is also used by: ${files% }. Rename this one to ${next}_${f#*_}"
    fi
  done
done

if ((problems > 0)); then
  echo "check-migration-order: $problems problem(s). A new migration takes a version later than $base's newest ($newest_base)." >&2
  exit 1
fi
echo "check-migration-order: $(echo "$added" | sed '/^$/d' | wc -l | tr -d ' ') added migration(s), all after $base's newest (${newest_base:-none})"
