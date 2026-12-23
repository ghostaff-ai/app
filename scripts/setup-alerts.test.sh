#!/usr/bin/env bash
# Tests scripts/setup-alerts.sh against stand-ins for gcloud and curl: what a first run makes, that a second
# one updates it instead of doubling it, and that nothing is made for an engine with no tick.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
failures=0
fail() { echo "FAIL: $1" >&2; failures=$((failures + 1)); }

fakes=$(mktemp -d)
trap 'rm -rf "$fakes"' EXIT
mkdir "$fakes/bin"
# gcloud: logs every call and keeps each policy file it is given. FAKE_TICKED=1 when the logs hold a finished
# tick; FAKE_THERE=1 when everything exists already, 2 when twice; FAKE_REFUSED: a list that fails.
cat >"$fakes/bin/gcloud" <<'FAKE'
#!/usr/bin/env bash
echo "gcloud $*" >>"$FAKE_DIR/log"
listed() { for ((i = 1; i <= ${FAKE_THERE:-0}; i++)); do echo "$1$i"; done; }
[ -z "${FAKE_REFUSED:-}" ] || [[ "$*" != "$FAKE_REFUSED"* ]] || { echo "PERMISSION_DENIED" >&2; exit 1; }
case "$*" in
  "auth print-access-token"*) echo token ;;
  "logging read"*) [ "${FAKE_TICKED:-1}" = 1 ] && echo 2026-12-22T10:00:00Z; exit 0 ;;
  "beta monitoring channels list"*) listed channels/ ;;
  "beta monitoring channels create"*) echo channels/new ;;
  "logging metrics list"*) [ "${FAKE_THERE:-0}" = 0 ] || echo metric ;;
  "alpha monitoring policies list"*) listed policies/ ;;
  "alpha monitoring policies create"* | "alpha monitoring policies update"*)
    file=$(sed 's/.*--policy-from-file //' <<<"$*")
    cp "$file" "$FAKE_DIR/$(jq -r .displayName "$file" | cut -d' ' -f1).json" ;;
esac
FAKE
# curl: how many ticks the metric has counted, FAKE_COUNTED; «refused» is an answer that is an error.
cat >"$fakes/bin/curl" <<'FAKE'
#!/usr/bin/env bash
echo "curl $*" >>"$FAKE_DIR/log"
[ "${FAKE_COUNTED:-}" != refused ] || { echo RESOURCE_EXHAUSTED; exit 22; }
echo '{"data":{"result":[{"value":[0,"'"${FAKE_COUNTED:-2.9}"'"]}]}}'
FAKE
chmod +x "$fakes/bin/"*

setup() { # [args…]
  rm -f "$fakes"/*.json; : >"$fakes/log"
  FAKE_DIR="$fakes" POINT_TRIES=2 POINT_WAIT=0 PATH="$fakes/bin:$PATH" bash "$root/scripts/setup-alerts.sh" "$@" >"$fakes/out" 2>&1
}
count() { grep -c -- "$1" "$fakes/log" || true; }
is() { # what expected got
  [ "$2" = "$3" ] || fail "$1: expected '$2', got '$3'"
}
changes=' \(create\|update\) '

# A first run: one channel, two metrics, four policies that write to that channel, and nothing else.
if ALERT_EMAIL=someone@example.com setup beta; then
  is "first: things changed" 7 "$(count "$changes")"
  is "first: channels" 1 "$(count 'channels create .*email_address=someone@example.com')"
  is "first: metrics" 2 "$(count 'logging metrics create')"
  is "first: policies" 4 "$(count 'policies create')"
  is "first: calls that name no project" 0 "$(grep '^gcloud' "$fakes/log" | grep -v print-access-token | grep -vc -- '--project ghostaff-beta')"
  for p in engine-errors engine-failing engine-5xx engine-no-tick; do
    [ -f "$fakes/$p.json" ] || { fail "first: no policy $p"; continue; }
    is "$p: its channel" '["channels/new"]' "$(jq -c .notificationChannels "$fakes/$p.json")"
    is "$p: its name" "$p (beta)" "$(jq -r .displayName "$fakes/$p.json")"
    is "$p: conditions" 1 "$(jq '.conditions | length' "$fakes/$p.json")"
  done
  is "policies that are on" "true true true true" "$(jq -r .enabled "$fakes"/engine-{errors,failing,5xx,no-tick}.json | xargs)"
  # Whole conditions: a wrong metric, comparison or reducer would make a policy that never writes.
  sum() { echo '{"alignmentPeriod":"'"$1"'","crossSeriesReducer":"REDUCE_SUM","perSeriesAligner":"ALIGN_DELTA"}'; }
  threshold() { jq -cS '.conditions[0].conditionThreshold' "$fakes/$1.json"; }
  is "errors: condition" "$(jq -ncS --argjson sum "$(sum 600s)" '{comparison: "COMPARISON_GT", thresholdValue: 10, duration: "0s", trigger: {count: 1}, aggregations: [$sum],
    filter: "resource.type=\"cloud_run_revision\" AND metric.type=\"logging.googleapis.com/user/engine_errors\""}')" "$(threshold engine-errors)"
  is "failing: condition" "$(jq -ncS --argjson sum "$(sum 600s)" '{comparison: "COMPARISON_GT", thresholdValue: 0, duration: "1800s", trigger: {count: 1}, aggregations: [$sum],
    filter: "resource.type=\"cloud_run_revision\" AND metric.type=\"logging.googleapis.com/user/engine_errors\""}')" "$(threshold engine-failing)"
  requests='resource.type="cloud_run_revision" AND resource.labels.service_name="engine" AND metric.type="run.googleapis.com/request_count"'
  is "5xx: condition" "$(jq -ncS --argjson sum "$(sum 300s)" --arg all "$requests" '{comparison: "COMPARISON_GT", thresholdValue: 0.2, duration: "600s", trigger: {count: 1},
    filter: ($all + " AND metric.labels.response_code_class=\"5xx\""), aggregations: [$sum], denominatorFilter: $all, denominatorAggregations: [$sum]}')" "$(threshold engine-5xx)"
  query=$(jq -r '.conditions[0].conditionPrometheusQueryLanguage.query' "$fakes/engine-no-tick.json")
  [[ "$query" == *"user_engine_ticks"*"[15m]"*"or vector(0)) < 1" ]] || fail "no tick: the query is '$query'"
  # Each metric a condition names costs $0.35 a month from 2027-09-01.
  is "no tick: metrics named" 1 "$(grep -o 'googleapis_com:' <<<"$query" | wc -l | tr -d ' ')"
  logs='resource.type="cloud_run_revision" AND resource.labels.service_name="engine"'
  grep -qF -- "--log-filter $logs AND severity>=ERROR AND NOT log_id(\"run.googleapis.com/requests\")" "$fakes/log" || fail "errors: what the metric counts"
  grep 'metrics create engine_ticks' "$fakes/log" | grep -qF -- "--log-filter $logs AND jsonPayload.message=\"engine.tick.run.finished\"" || fail "ticks: what the metric counts"
else
  fail "first: exited $? ($(tail -3 "$fakes/out"))"
fi

# Again, all of it there: updated in place, nothing made.
if FAKE_THERE=1 setup beta other@example.com; then
  is "again: things made" 0 "$(count ' create ')"
  is "again: things updated" 7 "$(count ' update ')"
  is "again: the address" 1 "$(count 'channels update channels/1 .*email_address=other@example.com')"
else
  fail "again: exited $? ($(tail -3 "$fakes/out"))"
fi

refused() { # what: the last setup failed and changed at most $2 things
  is "$1: things changed" "$2" "$(count "$changes")"
}
# An engine with no finished tick: nothing is made, or its «no tick» would email at once.
FAKE_TICKED=0 setup beta a@example.com && fail "no tick yet: exited 0"
refused "no tick yet" 0
# The metric has counted nothing yet: no policy.
FAKE_COUNTED=0 setup beta a@example.com && fail "nothing counted: exited 0"
is "nothing counted: policies" 0 "$(count 'policies')"
grep -q "has counted nothing" "$fakes/out" || fail "nothing counted: no reason printed"
# Google refuses the read: it stops at once with the reason, not after the whole wait as if nothing had ticked.
FAKE_COUNTED=refused setup beta a@example.com && fail "count refused: exited 0"
is "count refused: reads" 1 "$(count '^curl')"
is "count refused: policies" 0 "$(count 'policies')"
grep -q RESOURCE_EXHAUSTED "$fakes/out" || fail "count refused: no reason printed"
# Two channels of that name, or a list Google refuses: it stops instead of making another.
FAKE_THERE=2 setup beta a@example.com && fail "two channels: exited 0"
refused "two channels" 0
FAKE_REFUSED="beta monitoring channels list" setup beta a@example.com && fail "channels refused: exited 0"
refused "channels refused" 0
FAKE_REFUSED="alpha monitoring policies list" setup beta a@example.com && fail "policies refused: exited 0"
is "policies refused: policies made" 0 "$(count 'policies create')"
# No address, or not one: usage, and Google is never called.
for bad in "" "nobody" "a@example.com,b@example.com"; do
  code=0; ALERT_EMAIL="" setup beta "$bad" || code=$?
  is "address '$bad': exit code" 2 "$code"
  is "address '$bad': calls" 0 "$(count .)"
done

if [ "$failures" -gt 0 ]; then echo "$failures failure(s)" >&2; exit 1; fi
echo "setup-alerts.sh: all good"
