#!/usr/bin/env bash
# An environment's engine alerts (docs/plans/ongoing/harvest-error-alerting.md): one email channel, two metrics
# counted from the engine's logs, and four alert policies that write to that address:
#
#   engine-errors    more than 10 ERROR lines in 10 minutes
#   engine-failing   some ERROR line in every 10 minutes, for half an hour on end
#   engine-5xx       over 20% of the answers are 5xx, for 10 minutes on end
#   engine-no-tick   no tick has finished in 15 minutes (the tick runs every 5)
#
#   ALERT_EMAIL=<address> bash scripts/setup-alerts.sh beta   # or prod; the address may be the second argument
#
# Run by a person with owner rights on the project; safe to re-run: what exists is updated in place, never
# doubled. Run it once the environment's engine is deployed and ticking, or it stops before making anything:
# an engine with no tick would email at once. Needs gcloud signed in as ghostaff.ai@gmail.com (scripts/env.sh
# picks the configuration).
#
# Cost: nothing before 2027-09-01, then $0.35 a month per metric a condition names, so each names one only.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/env.sh "${1:-}"

EMAIL=${2:-${ALERT_EMAIL:-}}
[[ "$EMAIL" =~ ^[^@[:space:],=]+@[^@[:space:],=]+\.[^@[:space:],=]+$ ]] ||
  { echo "usage: ALERT_EMAIL=<address> bash scripts/setup-alerts.sh beta|prod" >&2; exit 2; }

# apps/engine/src/tick.ts logs it at the end of each tick (its test holds the two names together).
TICK_EVENT=engine.tick.run.finished
ENGINE_LOGS='resource.type="cloud_run_revision" AND resource.labels.service_name="engine"'
CHANNEL_NAME="Engine alerts"
# How long to wait for the tick's metric to count its first tick: a tick every 5 minutes, then up to 10 for the metric.
POINT_TRIES=${POINT_TRIES:-40} POINT_WAIT=${POINT_WAIT:-30}

echo "== $GHOSTAFF_ENV: the engine's alerts in $P"
ticked=$(gcloud logging read "$ENGINE_LOGS AND jsonPayload.message=\"$TICK_EVENT\"" --project "$P" \
  --freshness 20m --limit 1 --format 'value(timestamp)')
[ -n "$ticked" ] || { echo "no $TICK_EVENT line in $P in 20 minutes: deploy the engine and turn its tick on first. Nothing was made." >&2; exit 1; }

echo "== The email channel"
# The one resource with this display name, or empty; two would leave the script guessing, so it stops.
only() { # kind name
  local found
  found=$(gcloud $1 list --project "$P" --filter "displayName=\"$2\"" --format 'value(name)') || return 1 # a failed read is not «none»
  [ "$(grep -c . <<<"$found")" -le 1 ] || { echo "more than one «$2» in $P: delete the extra one by hand" >&2; return 1; }
  echo "$found"
}
channel=$(only "beta monitoring channels" "$CHANNEL_NAME")
if [ -n "$channel" ]; then
  gcloud beta monitoring channels update "$channel" --project "$P" --update-channel-labels "email_address=$EMAIL" >/dev/null
else
  channel=$(gcloud beta monitoring channels create --project "$P" --display-name "$CHANNEL_NAME" --type email \
    --channel-labels "email_address=$EMAIL" --format 'value(name)')
fi
[ -n "$channel" ] || { echo "the channel has no name" >&2; exit 1; }

echo "== The metrics"
metric() { # name description filter
  local verb=create
  # Listed, not described: a refused or failed read stops here instead of looking like a missing metric.
  local found; found=$(gcloud logging metrics list --project "$P" --filter "name=$1" --format 'value(name)')
  [ -z "$found" ] || verb=update
  gcloud logging metrics "$verb" "$1" --project "$P" --description "$2" --log-filter "$3" >/dev/null
}
# Cloud Run's own request lines are ERROR too when the answer is 5xx: the 5xx policy watches those.
metric engine_errors "ERROR lines the engine wrote" \
  "$ENGINE_LOGS AND severity>=ERROR AND NOT log_id(\"run.googleapis.com/requests\")"
metric engine_ticks "Ticks of the engine that got to the end" "$ENGINE_LOGS AND jsonPayload.message=\"$TICK_EVENT\""

# Fewer than one tick in 15 minutes; no data at all counts as none.
TICKS='(sum(increase(logging_googleapis_com:user_engine_ticks{monitored_resource="cloud_run_revision"}[15m])) or vector(0))'

echo "== Waiting for engine_ticks to count a tick, or its policy would email at once"
# How many ticks it has counted in 15 minutes. A refused or failed read stops the script with Google's answer;
# the project is named because a person's token is otherwise billed, and limited, as gcloud's own shared project.
counted() {
  local token answer
  token=$(gcloud auth print-access-token) || return 1
  answer=$(curl -sS --fail-with-body --retry 3 -G -H "Authorization: Bearer $token" -H "X-Goog-User-Project: $P" \
    --data-urlencode "query=$TICKS" \
    "https://monitoring.googleapis.com/v1/projects/$P/location/global/prometheus/api/v1/query") ||
    { echo "Cloud Monitoring did not answer: $answer" >&2; return 1; }
  jq -er '.data.result[0].value[1] | tonumber | floor' <<<"$answer"
}
for ((i = 1; ; i++)); do
  ticks=$(counted)
  [ "$ticks" -lt 1 ] || break
  [ "$i" -lt "$POINT_TRIES" ] || { echo "engine_ticks has counted nothing: no policy was made or changed. Run this again once it has." >&2; exit 1; }
  sleep "$POINT_WAIT"
done

echo "== The policies"
policy() { # name what-to-do condition-json
  local existing file
  existing=$(only "alpha monitoring policies" "$1 ($GHOSTAFF_ENV)")
  file=$(mktemp)
  jq -n --arg name "$1 ($GHOSTAFF_ENV)" --arg doc "$2" --arg channel "$channel" --argjson condition "$3" '{
    displayName: $name, combiner: "OR", enabled: true, notificationChannels: [$channel],
    documentation: {content: $doc, mimeType: "text/markdown"},
    alertStrategy: {autoClose: "1800s"},
    conditions: [{displayName: $name} + $condition]
  }' >"$file"
  if [ -n "$existing" ]; then
    gcloud alpha monitoring policies update "$existing" --project "$P" --policy-from-file "$file" >/dev/null
  else
    gcloud alpha monitoring policies create --project "$P" --policy-from-file "$file" >/dev/null
  fi
  rm -f "$file"
  echo "$1 ($GHOSTAFF_ENV)"
}
LOGS="https://console.cloud.google.com/logs/query?project=$P"
RUN='resource.type="cloud_run_revision" AND resource.labels.service_name="engine" AND metric.type="run.googleapis.com/request_count"'

policy engine-errors "The engine wrote more than 10 ERROR lines in 10 minutes. [Logs]($LOGS): \`severity>=ERROR\`, service \`engine\`." "$(
  jq -n '{conditionThreshold: {
    filter: "resource.type=\"cloud_run_revision\" AND metric.type=\"logging.googleapis.com/user/engine_errors\"",
    aggregations: [{alignmentPeriod: "600s", perSeriesAligner: "ALIGN_DELTA", crossSeriesReducer: "REDUCE_SUM"}],
    comparison: "COMPARISON_GT", thresholdValue: 10, duration: "0s", trigger: {count: 1}
  }}')"
# The slow fault the first policy misses: one step failing on every tick is an ERROR each 5 minutes, 2 in its 10.
policy engine-failing "The engine has kept writing ERROR lines for half an hour, though few: often one step that fails on every tick. [Logs]($LOGS): \`severity>=ERROR\`, service \`engine\`." "$(
  jq -n '{conditionThreshold: {
    filter: "resource.type=\"cloud_run_revision\" AND metric.type=\"logging.googleapis.com/user/engine_errors\"",
    aggregations: [{alignmentPeriod: "600s", perSeriesAligner: "ALIGN_DELTA", crossSeriesReducer: "REDUCE_SUM"}],
    comparison: "COMPARISON_GT", thresholdValue: 0, duration: "1800s", trigger: {count: 1}
  }}')"
# A ratio of one metric with itself in a single condition, so it is billed as one. For 10 minutes on end: with
# little traffic a single failure is a large share of its five minutes.
policy engine-5xx "Over 20% of the engine's answers have been 5xx for 10 minutes. [Logs]($LOGS): \`httpRequest.status>=500\`, service \`engine\`." "$(
  jq -n --arg run "$RUN" '{alignmentPeriod: "300s", perSeriesAligner: "ALIGN_DELTA", crossSeriesReducer: "REDUCE_SUM"} as $sum |
  {conditionThreshold: {
    filter: ($run + " AND metric.labels.response_code_class=\"5xx\""), aggregations: [$sum],
    denominatorFilter: $run, denominatorAggregations: [$sum],
    comparison: "COMPARISON_GT", thresholdValue: 0.2, duration: "600s", trigger: {count: 1}
  }}')"
# Five minutes more before it writes: a log metric can come late, and a late tick is not a missing one.
policy engine-no-tick "No tick of the engine has finished in 15 minutes: runs, routines and notifications are stopped. Look at the job \`tick\` in Cloud Scheduler and at the service \`engine\`. [Logs]($LOGS): \`$TICK_EVENT\`." "$(
  jq -n --arg query "$TICKS < 1" '{conditionPrometheusQueryLanguage: {query: $query, duration: "300s", evaluationInterval: "60s"}}')"

echo "== $GHOSTAFF_ENV's alerts write to the channel «${CHANNEL_NAME}»."
