-- Usage data: usage_day's counts from product_events (usage-data.md). Equipo's filters are summed by the filter
-- chosen, as the widgets are by what was done; a day is a Madrid day; each organisation keeps its own rows; and only
-- the engine (service_role) may call it.
begin;
select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com');

insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana');

insert into public.product_events (org_id, actor, name, attrs, at) values
  ('10000000-0000-0000-0000-000000000001', '0123456789abcdef', 'team_filtered', '{"filter": "mine"}', '2026-12-20 09:00+01'),
  ('10000000-0000-0000-0000-000000000001', '0123456789abcdef', 'team_filtered', '{"filter": "mine"}', '2026-12-20 18:00+01'),
  ('10000000-0000-0000-0000-000000000001', 'fedcba9876543210', 'team_filtered', '{"filter": "waiting"}', '2026-12-20 10:00+01'),
  -- 00:30 in Madrid on the 21st: the next day's.
  ('10000000-0000-0000-0000-000000000001', '0123456789abcdef', 'team_filtered', '{"filter": "mine"}', '2026-12-20 23:30+00'),
  ('10000000-0000-0000-0000-000000000001', '0123456789abcdef', 'widget_edited', '{"what": "look"}', '2026-12-20 11:00+01'),
  ('10000000-0000-0000-0000-000000000002', 'aaaaaaaaaaaaaaaa', 'team_filtered', '{"filter": "mine"}', '2026-12-20 12:00+01');

create function pg_temp.metric(org uuid, day date, name text) returns text language sql as $$
  select c ->> 'value' from jsonb_array_elements(public.usage_day(day) -> 'counts') c
  where c ->> 'org_id' = org::text and c ->> 'metric' = name
$$;

select is(pg_temp.metric('10000000-0000-0000-0000-000000000001', '2026-12-20', 'team_filtered_mine'), '2',
  'Equipo''s filters are summed by the filter chosen');
select is(pg_temp.metric('10000000-0000-0000-0000-000000000001', '2026-12-20', 'team_filtered_waiting'), '1',
  '... each filter its own metric');
select is(pg_temp.metric('10000000-0000-0000-0000-000000000001', '2026-12-20', 'team_filtered_all'), null,
  '... and a filter nobody chose has no row');
select is(pg_temp.metric('10000000-0000-0000-0000-000000000001', '2026-12-21', 'team_filtered_mine'), '1',
  'a choice after midnight in Madrid counts on the next day');
select is(pg_temp.metric('10000000-0000-0000-0000-000000000002', '2026-12-20', 'team_filtered_mine'), '1',
  'another organisation''s choices are counted in its own row');
select is(pg_temp.metric('10000000-0000-0000-0000-000000000001', '2026-12-20', 'widget_edited_look'), '1',
  'the widgets are still counted as before');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select public.usage_day('2026-12-20') $$, '42501', null, 'a member, even an owner, cannot read the counts');
reset role;
set local role anon;
select throws_ok($$ select public.usage_day('2026-12-20') $$, '42501', null, '... nor can anyone signed out');
reset role;

select * from finish();
rollback;
