-- The kinds of thing whose last answers earn an agent a step (20261213350000_autonomy_streaks.sql), here with
-- streaks of 2: only plain OKs, only since the level was chosen, never the main agent's, a rule, a kind at
-- 'alone' nor a tray where each person answers for themselves, and only the engine asks.
begin;
select plan(20);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'ana@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana');
insert into public.agents (id, org_id, name, ghost, department, member_default, is_main) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Redes', 'redes', 'marketing', 'read', false),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Dirección', 'secretaria', 'direccion', 'talk', true),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Taller', 'base', 'direccion', 'talk', false);
insert into public.trays (org_id, agent_id, name, title, actions, sha, created_at) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'piezas', 'Piezas',
   '[{"id":"sale","label":"Que salga"},{"id":"no-sale","label":"Que no salga"}]', 's1', null);

create function pg_temp.asked(agent uuid, kind text, answer text, note text, at timestamptz) returns void language sql as $$
  insert into public.decisions (org_id, agent_id, record_id, source_path, area, kind, question, context, proposed_by, created_on, answer, answer_note, answered_at, answered_by_name, answer_source)
  select a.org_id, a.id, 'r' || replace(gen_random_uuid()::text, '-', ''), 'por-decidir/x.yaml', 'redes', kind, '¿?', 'ctx', 'redes', '2026-12-01', answer, note, at, 'Ana', 'record'
  from public.agents a where a.id = agent;
$$;
create function pg_temp.trayed(action text, note text, at timestamptz) returns void language sql as $$
  insert into public.answers (org_id, agent_id, source, tray, item, action, note, answered_at)
  values ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'tray', 'piezas', gen_random_uuid()::text, action, note, at);
$$;
create function pg_temp.ready(org text default '1') returns text language sql as $$
  select coalesce(string_agg(kind || ' ' || coalesce(level, '-') || ' ' || yes, ', ' order by kind), '')
  from public.autonomy_streaks(('10000000-0000-0000-0000-00000000000' || org)::uuid, 2);
$$;

select pg_temp.asked('30000000-0000-0000-0000-000000000001', 'precio', 'ok', null, '2026-12-01T10:00Z');
select pg_temp.trayed('sale', null, '2026-12-01T10:00Z');
select is(pg_temp.ready(), '', 'a streak not yet long enough earns nothing');

select pg_temp.asked('30000000-0000-0000-0000-000000000001', 'precio', 'ok', ' ', '2026-12-02T10:00Z');
select pg_temp.trayed('sale', null, '2026-12-02T10:00Z');
select is(pg_temp.ready(), 'decision:precio - OK, tray:piezas - Que salga', 'the last answers all a plain OK earn a step, for a decision and for a tray by its first action');
select results_eq(
  $$ select agent_id, title from public.autonomy_streaks('10000000-0000-0000-0000-000000000001', 2) order by kind $$,
  $$ values ('30000000-0000-0000-0000-000000000001'::uuid, 'precio'), ('30000000-0000-0000-0000-000000000001', 'Piezas') $$, '... with whose it is and its name');

select pg_temp.asked('30000000-0000-0000-0000-000000000001', 'regla', 'ok', null, '2026-12-02T10:00Z') from generate_series(1, 2);
select pg_temp.asked('30000000-0000-0000-0000-000000000002', 'precio', 'ok', null, '2026-12-02T10:00Z') from generate_series(1, 2);
select is(pg_temp.ready(), 'decision:precio - OK, tray:piezas - Que salga', 'never a rule, nor the main agent''s');
select is(pg_temp.ready('2'), '', 'another organisation has none of it');

select pg_temp.asked('30000000-0000-0000-0000-000000000001', 'precio', 'no', null, '2026-12-02T10:00Z');
select pg_temp.trayed('no-sale', null, '2026-12-03T10:00Z');
select is(pg_temp.ready(), '', 'a no breaks it, even one of the same minute, and so does any action but the first');
update public.answers set undone_at = now() where action = 'no-sale';
select is(pg_temp.ready(), 'tray:piezas - Que salga', 'an answer taken back does not count');
select pg_temp.trayed('sale', 'más corto', '2026-12-04T10:00Z');
select is(pg_temp.ready(), '', 'an OK with a note corrects it: not a plain one');
select pg_temp.trayed('sale', null, '2026-12-05T10:00Z') from generate_series(1, 2);
select is(pg_temp.ready(), 'tray:piezas - Que salga', 'only the latest count');

-- Each step is earned on its own.
insert into public.agent_autonomy (org_id, agent_id, kind, level, updated_at) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'tray:piezas', 'asks', '2026-12-06T10:00Z');
select is(pg_temp.ready(), '', 'answers from before the level was chosen do not count');
select pg_temp.trayed('sale', null, '2026-12-07T10:00Z') from generate_series(1, 2);
select is(pg_temp.ready(), 'tray:piezas asks Que salga', '... those since do');
update public.agent_autonomy set level = 'alone';
select is(pg_temp.ready(), '', 'nothing is above «alone»');
update public.agent_autonomy set level = 'veto';

-- A tray gone and back by the same name is another one.
update public.trays set created_at = '2026-12-08T10:00Z' where name = 'piezas';
select is(pg_temp.ready(), '', 'a tray''s answers from before it was there are another''s');
select pg_temp.trayed('sale', null, '2026-12-09T10:00Z') from generate_series(1, 2);
select is(pg_temp.ready(), 'tray:piezas veto Que salga', '... its own count');

-- Each person's «seen» in a tray where each answers for themselves is not a yes to the agent
-- (20261219000000_tray_answers_per_person.sql).
insert into public.trays (org_id, agent_id, name, title, actions, sha, each_person, created_at) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'novedades', 'Novedades',
   '[{"id":"visto","label":"Visto"},{"id":"comentar","label":"Comentar"}]', 's2', true, '2026-12-08T10:00Z');
insert into public.answers (org_id, agent_id, source, tray, item, action, answered_at)
select '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'tray', 'novedades', 'pantalla-1', 'visto', '2026-12-09T10:00Z'
from generate_series(1, 2);
select is(pg_temp.ready(), 'tray:piezas veto Que salga', 'a tray where each person answers for themselves earns no step');
update public.trays set each_person = false where name = 'novedades';
select is(pg_temp.ready(), 'tray:novedades - Visto, tray:piezas veto Que salga', '... the same answers in an ordinary tray would');
update public.trays set each_person = true where name = 'novedades';

-- Who asks.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select * from public.autonomy_streaks('10000000-0000-0000-0000-000000000001', 2) $$, '42501', null, 'not even an owner asks for it');

set local role service_role;
set local request.jwt.claims = '{"role": "service_role"}';
select is(pg_temp.ready(), 'tray:piezas veto Que salga', 'the engine does');
select is((select count(*)::int from public.list_agent_autonomy('10000000-0000-0000-0000-000000000001') where level = 'veto'), 1,
  'the engine reads the levels as well, for a turn nobody asked for');
select is((select count(*)::int from public.list_agent_autonomy('10000000-0000-0000-0000-000000000002')), 0, '... one organisation''s at a time');

select * from finish();
rollback;
