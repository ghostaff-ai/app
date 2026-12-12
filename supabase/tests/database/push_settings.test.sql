-- Which pushes a person wants (20261210300000_push_settings.sql): only what is switched off is stored,
-- each person reads and changes only their own, in their own organisations, and a push switched off is
-- never queued: an agent's reply or failure, General, the daily summary, a whole company, or all of it.
begin;
select plan(37);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'ola@example.com');

insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Ola');

insert into public.agents (id, org_id, name, ghost, department, member_default) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Secretaría', 'secretaria', 'direccion', 'talk'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Redes', 'redes', 'marketing', 'talk'),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'Cuentas', 'finanzas', 'finanzas', 'none'),
  ('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002', 'Taller', 'secretaria', 'direccion', 'talk');

insert into public.device_tokens (user_id, token, platform, bundle_id, time_zone) values
  ('00000000-0000-0000-0000-00000000000a', 'tok-ana', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid'),
  ('00000000-0000-0000-0000-00000000000b', 'tok-bea', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid'),
  ('00000000-0000-0000-0000-00000000000c', 'tok-ola', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid');

create temporary table ids (name text primary key, id uuid) on commit drop;
grant all on ids to authenticated, service_role;
insert into ids select 'general', id from public.threads where org_id = '10000000-0000-0000-0000-000000000001' and kind = 'general';

-- An agent's finished answer to Bea's last message in a thread, with a fresh id; returns how many pushes
-- it queued for her.
create function pg_temp.reply(thread uuid, agent uuid, st text) returns bigint language plpgsql as $$
declare
  mid uuid := gen_random_uuid();
begin
  insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, reply_to)
  values (mid, thread, '10000000-0000-0000-0000-000000000001', 'agent', agent, 'Agente', '[]', st,
          (select q.id from public.messages q where q.thread_id = thread and q.author_user = '00000000-0000-0000-0000-00000000000b'
           order by q.created_at desc limit 1));
  return (select count(*) from public.push_outbox o where o.message_id = mid and o.user_id = '00000000-0000-0000-0000-00000000000b');
end;
$$;

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
-- Bea writes to Secretaría and Redes: their answers are hers.
insert into ids select 'secretaria', thread_id from public.chat_with('20000000-0000-0000-0000-000000000001', 'Hola');
insert into ids select 'redes', thread_id from public.chat_with('20000000-0000-0000-0000-000000000002', 'Hola');

select is((select count(*) from public.push_mutes), 0::bigint, 'everything starts on: nothing is stored');
select is((select count(*) from public.push_preferences), 0::bigint, '... not even her preferences');

-- Switching.
select lives_ok($$ select public.set_push_switch('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'reply', false) $$,
  'a member switches off an agent''s replies');
select lives_ok($$ select public.set_push_switch('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'reply', false) $$,
  '... twice, harmlessly');
select results_eq($$ select org_id, agent_id, kind from public.push_mutes $$,
  $$ values ('10000000-0000-0000-0000-000000000001'::uuid, '20000000-0000-0000-0000-000000000002'::uuid, 'reply') $$,
  '... and one row says so');
select throws_ok($$ select public.set_push_switch('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'loud', false) $$,
  '22023', null, 'an unknown kind is refused');
select throws_ok($$ select public.set_push_switch('10000000-0000-0000-0000-000000000001', null, 'reply', false) $$,
  '22023', null, 'a reply switch names its agent');
select throws_ok($$ select public.set_push_switch('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'daily', false) $$,
  '22023', null, 'a company''s switch names none');
select throws_ok($$ select public.set_push_switch('10000000-0000-0000-0000-000000000001', null, 'daily', null) $$,
  '22023', null, 'on or off must be said');
select throws_ok($$ select public.set_daily_push_hour(24) $$, '22023', null, 'an hour is 0 to 23');
select throws_ok($$ insert into public.push_mutes (user_id, org_id, kind) values ('00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', 'all') $$,
  '42501', null, 'the table is written only through the functions');

-- Another organisation, an agent she can't see, another person.
select throws_ok($$ select public.set_push_switch('10000000-0000-0000-0000-000000000002', null, 'daily', false) $$,
  '42501', null, 'not in an organisation she isn''t a member of');
select throws_ok($$ select public.set_push_switch('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000004', 'reply', false) $$,
  '42501', null, 'nor with another organisation''s agent');
select throws_ok($$ select public.set_push_switch('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', 'reply', false) $$,
  '42501', null, 'nor with an agent she has none on');
select throws_ok($$ select public.wants_push('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', null, 'daily') $$,
  '42501', null, 'nobody asks from the app what another person wants');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is((select count(*) from public.push_mutes), 0::bigint, 'another member of the same company doesn''t read hers');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select count(*) from public.push_mutes), 0::bigint, '... nor another organisation''s member');
select throws_ok($$ select public.set_push_switch('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'reply', true) $$,
  '42501', null, '... who cannot switch anything in it either');
set local request.jwt.claims = '{"role": "authenticated"}';
select throws_ok($$ select public.set_push_paused(true) $$, '42501', null, 'without signing in, nothing is paused');

-- What gets queued.
reset role;
select is(pg_temp.reply((select id from ids where name = 'redes'), '20000000-0000-0000-0000-000000000002', 'done'), 0::bigint,
  'Redes'' reply reaches her no more');
select is(pg_temp.reply((select id from ids where name = 'redes'), '20000000-0000-0000-0000-000000000002', 'failed'), 1::bigint,
  '... its failure still does: the two are apart');
select is(pg_temp.reply((select id from ids where name = 'secretaria'), '20000000-0000-0000-0000-000000000001', 'done'), 1::bigint,
  '... and another agent''s reply too');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select public.set_push_switch('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'failed', false);
reset role;
select is(pg_temp.reply((select id from ids where name = 'secretaria'), '20000000-0000-0000-0000-000000000001', 'failed'), 0::bigint,
  'an agent''s failures switched off reach her no more');

set local role authenticated;
select public.set_push_switch('10000000-0000-0000-0000-000000000001', null, 'all', false);
reset role;
select is(pg_temp.reply((select id from ids where name = 'secretaria'), '20000000-0000-0000-0000-000000000001', 'done'), 0::bigint,
  'the whole company off: nothing from it');
set local role authenticated;
select public.set_push_switch('10000000-0000-0000-0000-000000000001', null, 'all', true);
reset role;
select is(pg_temp.reply((select id from ids where name = 'secretaria'), '20000000-0000-0000-0000-000000000001', 'done'), 1::bigint,
  '... back on, its agents'' own switches hold again');

set local role authenticated;
select public.set_push_paused(true);
select results_eq($$ select paused, daily_hour from public.push_preferences $$, $$ values (true, 9::smallint) $$,
  'pausing everything keeps the summary''s hour');
reset role;
select is(pg_temp.reply((select id from ids where name = 'secretaria'), '20000000-0000-0000-0000-000000000001', 'done'), 0::bigint,
  'paused: nothing at all');
set local role authenticated;
select public.set_push_paused(false);

-- General: Ana writes, Bea hears; Bea switches General off.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
insert into ids select 'g1', id from public.post_message((select id from ids where name = 'general'), 'Mañana abrimos a las 7');
reset role;
select is((select count(*) from public.push_outbox where message_id = (select id from ids where name = 'g1') and user_id = '00000000-0000-0000-0000-00000000000b'),
  1::bigint, 'General reaches her');
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select public.set_push_switch('10000000-0000-0000-0000-000000000001', null, 'general', false);
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
insert into ids select 'g2', id from public.post_message((select id from ids where name = 'general'), 'Y cerramos a las 3');
reset role;
select is((select count(*) from public.push_outbox where message_id = (select id from ids where name = 'g2') and user_id = '00000000-0000-0000-0000-00000000000b'),
  0::bigint, '... until she switches it off');
select is((select count(*) from public.push_outbox where message_id = (select id from ids where name = 'g2')),
  0::bigint, '... which touches only her: Ana wrote it, so it was never hers');
-- An agent's answer in General to Bea's question.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
insert into ids select 'q', id from public.post_message((select id from ids where name = 'general'), '@Secretaría ¿qué hay hoy?');
reset role;
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, reply_to)
values ('40000000-0000-0000-0000-0000000000a1', (select id from ids where name = 'general'), '10000000-0000-0000-0000-000000000001', 'agent', '20000000-0000-0000-0000-000000000001',
        'Secretaría', '[]', 'done', (select id from ids where name = 'q'));
select is((select count(*) from public.push_outbox where message_id = '40000000-0000-0000-0000-0000000000a1'),
  0::bigint, '... nor does an agent''s answer to her there');

-- The daily summary.
insert into public.decisions (id, org_id, record_id, source_path, area, kind, question, context, proposed_by, created_on) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'a', 'por-decidir/a.yaml', 'finanzas', 'precio', '¿A?', 'ctx', 'finanzas', '2026-12-10');
set local role service_role;
select results_eq(
  $$ select daily_hour, waiting from public.daily_push_candidates() where user_id = '00000000-0000-0000-0000-00000000000b' $$,
  $$ values (9, 1) $$, 'the summary comes at 09:00 by default');
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select public.set_daily_push_hour(7);
set local role service_role;
select results_eq(
  $$ select daily_hour from public.daily_push_candidates() where user_id = '00000000-0000-0000-0000-00000000000b' $$,
  $$ values (7) $$, '... or at the hour she chose');
set local role authenticated;
select public.set_push_switch('10000000-0000-0000-0000-000000000001', null, 'daily', false);
set local role service_role;
select is((select count(*) from public.daily_push_candidates() where user_id = '00000000-0000-0000-0000-00000000000b'), 0::bigint,
  'a company whose summary she switched off is left out of hers');
select is((select count(*) from public.daily_push_candidates() where user_id = '00000000-0000-0000-0000-00000000000a'), 1::bigint,
  '... and stays in Ana''s');
set local role authenticated;
select public.set_push_switch('10000000-0000-0000-0000-000000000001', null, 'daily', true);
select public.set_push_paused(true);
set local role service_role;
select is((select count(*) from public.daily_push_candidates() where user_id = '00000000-0000-0000-0000-00000000000b'), 0::bigint,
  'paused, she gets no summary either');

-- Leaving the company takes nothing with it but her switches stay harmless; an agent removed takes its rows.
reset role;
delete from public.agents where id = '20000000-0000-0000-0000-000000000002';
select is((select count(*) from public.push_mutes where agent_id = '20000000-0000-0000-0000-000000000002'), 0::bigint,
  'an agent removed takes its switches with it');

select * from finish();
rollback;
