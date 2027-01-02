-- A programme's bell (20270102100000_program_bells.sql, escuchar.md decision 9): whoever may see its agent switches it
-- for themselves, another organisation never does; a new episode tells once whoever has it on and may still hear it.
begin;
select plan(20);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'beto@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'dani@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Beto'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'member', 'Dani'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');
insert into public.agents (id, org_id, name, ghost, department, member_default) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Productor', 'base', 'marketing', 'read');
insert into public.agent_access (org_id, agent_id, user_id, level) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'none');
insert into public.programs (id, org_id, agent_id, key, name, last_number) values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'la mesa', 'La Mesa', 7);

create function pg_temp.publish(title text, day date) returns jsonb language sql as $$
  select public.publish_episode('30000000-0000-0000-0000-000000000001', 'La Mesa', null, title, day, 'Resumen',
    '[{"lang":"es","path":"10000000-0000-0000-0000-000000000001/t/a.mp3","mediaType":"audio/mpeg"}]')
$$;
create function pg_temp.told(person text) returns int language sql as $$
  select count(*)::int from public.push_outbox where user_id = person::uuid and collapse_id like 'episode:%'
$$;

-- Off for everyone until they turn it on.
select lives_ok($$ select pg_temp.publish('Ocho', current_date) $$, 'an episode with nobody to tell');
select is((select count(*)::int from public.push_outbox), 0, 'the bell starts off: nobody is told');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.set_program_bell('40000000-0000-0000-0000-000000000001', true) $$, 'a member turns it on');
select lives_ok($$ select public.set_program_bell('40000000-0000-0000-0000-000000000001', true) $$, '... and again changes nothing');
select is((select count(*)::int from public.program_bells), 1, '... one bell, hers to read');
select throws_ok($$ select public.set_program_bell('40000000-0000-0000-0000-000000000001', null) $$, '22023', null, 'on or off is said');
select throws_ok($$ insert into public.program_bells (user_id, org_id, program_id) values ('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001') $$, '42501', null, 'nobody writes the table');

-- Who may only read the agent may too.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select count(*)::int from public.program_bells), 0, 'another''s bell is not read');
select lives_ok($$ select public.set_program_bell('40000000-0000-0000-0000-000000000001', true) $$, 'who may read the agent turns it on');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok($$ select public.set_program_bell('40000000-0000-0000-0000-000000000001', true) $$, 'P0002', null, 'another organisation''s member is refused');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select throws_ok($$ select public.set_program_bell('40000000-0000-0000-0000-000000000001', true) $$, 'P0002', null, '... and so is who can''t see the agent');
reset role;

-- A new episode tells them, by its number and never its title, and opens it. The agent's silenced chat is another switch.
insert into public.push_mutes (user_id, org_id, agent_id, kind) values
  ('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'chat');
create temporary table published as select pg_temp.publish('Nueve', current_date) as r;
select results_eq(
  $$ select user_id, title, body, data from public.push_outbox order by user_id $$,
  $$ select u::uuid, 'La Mesa', 'Episodio 9 ya disponible',
            jsonb_build_object('kind', 'notice', 'orgId', '10000000-0000-0000-0000-000000000001', 'route', '/programa/40000000-0000-0000-0000-000000000001?episodio=' || (select r->>'episodeId' from published))
     from unnest(array['00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b']) u $$,
  'who has the bell on is told, even with the agent''s chat silenced');
select lives_ok($$ select pg_temp.publish('Nueve', current_date) $$, 'the same episode published again');
select is(pg_temp.told('00000000-0000-0000-0000-00000000000a'), 1, '... tells nobody twice');
select lives_ok($$ select pg_temp.publish('Antiguo', current_date - 8) $$, 'an older episode brought in');
select is(pg_temp.told('00000000-0000-0000-0000-00000000000a'), 1, '... tells nobody');

-- The wider switches win, and so does losing the agent.
insert into public.push_mutes (user_id, org_id, kind) values
  ('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', 'all');
insert into public.agent_access (org_id, agent_id, user_id, level) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'none');
select pg_temp.publish('Once', current_date);
select is(pg_temp.told('00000000-0000-0000-0000-00000000000a'), 1, 'a space switched off sends nothing');
select is(pg_temp.told('00000000-0000-0000-0000-00000000000b'), 1, '... nor does a programme they no longer see');

-- Off again, and gone with the person.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select public.set_program_bell('40000000-0000-0000-0000-000000000001', false);
select is((select count(*)::int from public.program_bells), 0, 'turned off, it is gone');
reset role;
select public.end_membership('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000a');
select is((select count(*)::int from public.program_bells), 0, 'who leaves takes their bell');

select * from finish();
rollback;
