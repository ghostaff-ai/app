-- A band read over Bluetooth (docs/plans/ongoing/band-bridge.md): its kinds of
-- record, and its daily metrics replaced for the days a call touched only, by
-- the engine alone.
begin;
select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com');

insert into public.organizations (id, slug, name, kind, created_by) values
  ('10000000-0000-0000-0000-000000000001', 'personal-ana', 'Personal', 'personal', '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-000000000003', 'personal-bea', 'Personal', 'personal', '00000000-0000-0000-0000-00000000000b');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000b', 'owner', 'Bea');

insert into health.sources (id, org_id, provider, external_user_id, consented_at, consent_version) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'veepoo', 'AA:BB:CC:DD:EE:FF', now(), 'band-bridge-v1'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'whoop', '42', now(), 'import-v1');

-- As the engine.
select lives_ok($$
  insert into health.records (org_id, source_id, provider, kind, external_id, payload, updated_at) values
    ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'veepoo', 'sample', 'sample:2026-12-19T10:05', '{"date": "2026-12-19"}', now()),
    ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'veepoo', 'rr', 'rr:2026-12-19T03:12', '{"date": "2026-12-19"}', now()),
    ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'veepoo', 'device', 'device:AA:BB:CC:DD:EE:FF', '{}', now()),
    ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'veepoo', 'awake', 'awake:2026-12-19T03:30', '{"date": "2026-12-19"}', now())
$$, 'a band keeps samples, RR blocks, its device and when its person was awake');

select throws_ok($$
  insert into health.records (org_id, source_id, provider, kind, external_id, payload, updated_at)
  values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'veepoo', 'ppg', 'x', '{}', now())
$$, '23514', null, 'an unknown kind is still refused');

insert into health.metrics (org_id, source_id, source, day, metric, value, unit) values
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'veepoo', '2026-12-17', 'steps', 1000, 'count'),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'veepoo', '2026-12-18', 'steps', 2000, 'count'),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'veepoo', '2026-12-18', 'avg_hr_bpm', 60, 'bpm'),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'whoop', '2026-12-18', 'strain', 9, 'score');

select lives_ok($$
  select health.replace_day_metrics('20000000-0000-0000-0000-000000000001', array['2026-12-18', '2026-12-19']::date[],
    '[{"day": "2026-12-18", "metric": "steps", "value": 2500, "unit": "count"},
      {"day": "2026-12-19", "metric": "steps", "value": 300, "unit": "count"}]')
$$, 'the engine replaces a band''s metrics for some days');
select results_eq($$
  select source || ' ' || day::text || ' ' || metric || ' ' || value::text from health.metrics order by source, day, metric
$$, array[
  'veepoo 2026-12-17 steps 1000',
  'veepoo 2026-12-18 steps 2500',
  'veepoo 2026-12-19 steps 300',
  'whoop 2026-12-18 strain 9'
], '... only those days of that source change: the day''s metric with no new row is gone, the others stay');
select is((select count(distinct org_id) from health.metrics where source = 'veepoo'), 1::bigint, '... in the source''s own space');

select lives_ok($$
  select health.replace_day_metrics('20000000-0000-0000-0000-000000000001', array['2026-12-19']::date[], '[]')
$$, 'no rows for a day empties it');
select is((select count(*) from health.metrics where source = 'veepoo' and day = '2026-12-19'), 0::bigint, '... and leaves nothing on it');

select throws_ok($$
  select health.replace_day_metrics('20000000-0000-0000-0000-000000000001', array['2026-12-18']::date[],
    '[{"day": "2026-12-17", "metric": "steps", "value": 1, "unit": "count"}]')
$$, '22023', null, 'a row on a day not being replaced is refused');
select is((select value from health.metrics where source = 'veepoo' and day = '2026-12-18' and metric = 'steps'), 2500::numeric,
  '... and changes nothing');
select throws_ok($$
  select health.replace_day_metrics('20000000-0000-0000-0000-000000000001', array[]::date[], '[]')
$$, '22023', null, 'no days is refused');
select throws_ok($$
  select health.replace_day_metrics('20000000-0000-0000-0000-0000000000ff', array['2026-12-18']::date[], '[]')
$$, 'P0002', null, 'an unknown source is refused');

-- As Ana, in her own personal space: she reads, never writes.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is((select count(*) from health.records where source_id = '20000000-0000-0000-0000-000000000001'), 4::bigint,
  'Ana reads her band''s records');
select throws_ok(
  $$ select health.replace_day_metrics('20000000-0000-0000-0000-000000000001', array['2026-12-18']::date[], '[]') $$,
  '42501', null, '... but cannot replace its metrics');

-- As Bea, from another space.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select count(*) from health.records) + (select count(*) from health.metrics), 0::bigint,
  'Bea sees none of Ana''s band');

select * from finish();
rollback;
