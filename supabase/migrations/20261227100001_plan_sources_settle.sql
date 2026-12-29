-- The plan sees the work (docs/plans/ongoing/plan-sees-the-work.md): what slices 1 and 2 left open before a code repo
-- is connected. A broken source or road waits before it is tried again, instead of failing every minute; a commit
-- that can't be read doesn't stop the walk for ever; and a commit keeps the paths it changed, so the roads that
-- apply to it are those of the settings when it is judged.
--
-- plan_sources.roads (20261225200000_code_evidence.sql) may now name, for each road, the step that ships a change:
-- `{ name, workflow, job, step?, paths }`. With `step`, a job proves its road only when that step succeeded: a job
-- may succeed with it skipped, having shipped nothing. The engine checks each road (planSourceRoads).

alter table public.plan_sources
  -- The plan mirrors that failed in a row, and when the last did: the engine waits 2^(failures-1) minutes, an hour at
  -- most, before it mirrors the source or reads its evidence again. Back to none on a mirror without failure.
  add column mirror_failures integer not null default 0 check (mirror_failures >= 0),
  add column mirror_failed_at timestamptz,
  -- The commit the walk could not read, and on how many syncs in a row: after 3, the engine stores it from its
  -- history entry, its files unread, and walks on. Null and none while the walk is not stuck.
  add column walk_stuck_sha text,
  add column walk_stuck_failures integer not null default 0 check (walk_stuck_failures >= 0),
  add constraint plan_sources_mirror_failures check ((mirror_failures = 0) = (mirror_failed_at is null)),
  add constraint plan_sources_walk_stuck check ((walk_stuck_failures = 0) = (walk_stuck_sha is null));

alter table public.code_commits
  -- The paths it changed, Markdown left out; null when its files could not be read, which is not «no code».
  add column paths text[],
  -- Its roads were the settings' of the day it was walked: they are worked out from `paths` when it is judged now,
  -- so a road added or changed later applies to the commits still waiting.
  drop column roads;

alter table public.code_roads
  -- The reads of the road's runs that failed in a row, and when the last did: each road waits on its own,
  -- 2^(failures-1) minutes, an hour at most. Back to none on a read without failure.
  add column failures integer not null default 0 check (failures >= 0),
  add column failed_at timestamptz,
  add constraint code_roads_failures check ((failures = 0) = (failed_at is null));
