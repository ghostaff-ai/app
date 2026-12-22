#!/usr/bin/env bash
# «How we know it works» of docs/plans/ongoing/company-runs-between-answers.md, read from an environment's database:
# one line per week (from Monday, UTC) of an organisation's agents and of what its people were asked. Only reads.
#
#   bash scripts/company-runs-weeks.sh beta <organisation id> [first Monday, YYYY-MM-DD; three whole weeks and this one if left out]
#
# - runs: what its agents ran by themselves (their timetable and the extra ones); useful: those that told something,
#   opened a decision or pushed code, as the weekly review counts them (credit_history).
# - code: every run that pushed code, whoever started it.
# - asked: the decisions opened, and the chat messages that said «te necesita» without a decision's card; per_person: what
#   the daily limit put before each person (asked_questions), over the people asked anything that week; beside: how many
#   went without counting (dated, in answer to the person, or reached by themselves).
# - answers: the cards people answered; messages: what they wrote to agents in their chats, where many of their answers
#   are given; code_per_reply: code / (answers + messages). This should rise while asked does not.
set -euo pipefail

if [ $# -lt 2 ]; then
  echo "usage: bash scripts/company-runs-weeks.sh beta|prod <organisation id> [first Monday]" >&2
  exit 2
fi
env=$1 org=$2
since=${3:-$(date -u -d "$(date -u +%F) -$(($(date -u +%u) + 20)) days" +%F)}
here=$(cd "$(dirname "$0")" && pwd)

# PostgREST answers at most 1000 rows: read on until a page comes short.
rows() {
  local at=0 page
  while :; do
    page=$(bash "$here/db-admin.sh" "$env" GET "/rest/v1/$1&org_id=eq.$org&limit=1000&offset=$at")
    jq -c 'if type == "array" then .[] else error("not a list: \(.)") end' <<<"$page"
    [ "$(jq length <<<"$page")" -lt 1000 ] && break
    at=$((at + 1000))
  done
}

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
rows "agent_runs?select=at:started_at,origin,state,noteworthy,decisions_opened,pushed_code&state=in.(done,failed)&started_at=gte.$since&order=started_at,id" >"$work/runs"
rows "decisions?select=at:created_on&created_on=gte.$since&order=created_on,id" >"$work/decisions"
rows "messages?select=at:created_at,parts&ping=eq.te_necesita&created_at=gte.$since&order=created_at,id" |
  jq -c 'select(any(.parts[]?; .type == "decision") | not) | del(.parts)' >"$work/needs"
rows "answers?select=at:answered_at&undone_at=is.null&answered_at=gte.$since&order=answered_at,id" >"$work/answers"
rows "messages?select=at:created_at,thread:threads!thread_id!inner(kind)&thread.kind=eq.agent&author_kind=eq.person&created_at=gte.$since&order=created_at,id" >"$work/messages"
rows "asked_questions?select=at:asked_at,user_id,beside_limit&asked_at=gte.$since&order=asked_at,decision_id,user_id" >"$work/asked"

jq -rn --slurpfile runs "$work/runs" --slurpfile decisions "$work/decisions" --slurpfile needs "$work/needs" \
  --slurpfile answers "$work/answers" --slurpfile messages "$work/messages" --slurpfile asked "$work/asked" '
  def week: (.at[0:10] + "T00:00:00Z" | fromdateiso8601) | . - (((strftime("%u") | tonumber) - 1) * 86400) | strftime("%Y-%m-%d");
  def of($w): map(select(week == $w));
  def per($n; $d): if $d == 0 then "-" else ($n / $d * 100 | round / 100 | tostring) end;
  ["week", "runs", "useful", "useful_%", "code", "asked", "per_person", "beside", "answers", "messages", "code_per_reply"],
  ([$runs, $decisions, $needs, $answers, $messages, $asked] | add | map(week) | unique[] as $w
    | ($runs | of($w)) as $all
    | ($all | map(select(.origin == "schedule" or .origin == "fill"))) as $own
    | ($own | map(select(.state == "done" and (.noteworthy or .decisions_opened > 0 or .pushed_code))) | length) as $useful
    | ($all | map(select(.pushed_code)) | length) as $code
    | ($answers | of($w) | length) as $n
    | ($messages | of($w) | length) as $m
    | ($asked | of($w)) as $a
    | [$w, ($own | length), $useful, (if ($own | length) == 0 then "-" else ($useful * 100 / ($own | length) | round) end), $code,
       (($decisions | of($w) | length) + ($needs | of($w) | length)),
       per($a | map(select(.beside_limit | not)) | length; $a | map(.user_id) | unique | length),
       ($a | map(select(.beside_limit)) | length), $n, $m, per($code; $n + $m)])
  | @tsv' | column -t
