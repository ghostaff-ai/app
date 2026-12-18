-- What people agreed in General, as Dirección's proposals for the plan (docs/plans/ongoing/roadmap.md, PR 3;
-- apps/engine/src/generalPlan.ts): once a day has its summary, the engine reads that day once more for what was
-- agreed. `plan_read_at` claims the day, in one statement, so it is read once; null while it waits.
alter table public.general_digests add column plan_read_at timestamptz;

-- The days summarised before this was read for nothing: they are not read now.
update public.general_digests set plan_read_at = created_at;
