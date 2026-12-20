-- A person takes the agent's browser (20261220000001_browser_handoffs.sql): who is asked and when, the card and the
-- push, joining and ending, the deadlines, the tick, and who may hear the hand-off's Realtime channel.
begin;
select plan(72);

-- The hour it is somewhere right now, so «day» and «night» hold whenever the test runs.
create function pg_temp.zone_at(local_hour integer) returns text language sql stable as $$
  select case when o > 0 then 'Etc/GMT-' || o when o < 0 then 'Etc/GMT+' || -o else 'Etc/GMT' end
  from (select ((local_hour - extract(hour from now() at time zone 'UTC')::integer + 36) % 24) - 12 as o) x
$$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'beto@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'dani@example.com'),
  ('00000000-0000-0000-0000-00000000000f', 'fede@example.com'),
  ('00000000-0000-0000-0000-000000000010', 'gema@example.com'),
  ('00000000-0000-0000-0000-000000000011', 'hugo@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Beto'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'member', 'Dani'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000f', 'member', 'Fede'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000010', 'member', 'Gema'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');
-- Empleo has a browser and answers to Dani, who therefore follows it; Nadie answers to nobody; Mesa has no browser;
-- Ayudante is Empleo's helper, with no person of its own.
insert into public.agents (id, org_id, name, ghost, department, member_default, browser, reports_to) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Empleo', 'base', 'direccion', 'talk', true,
   '00000000-0000-0000-0000-00000000000d'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Nadie', 'base', 'direccion', 'talk', true, null),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'Mesa', 'base', 'direccion', 'talk', false, null);
insert into public.agents (id, org_id, name, ghost, department, member_default, browser, reports_to_agent) values
  ('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', 'Ayudante', 'base', 'direccion', 'talk', true,
   '20000000-0000-0000-0000-000000000001');
-- Everyone's phone is at noon, but Fede's, at three in the morning. Hugo's says a zone that doesn't exist.
insert into public.device_tokens (token, user_id, platform, bundle_id, time_zone) values
  ('token-ana', '00000000-0000-0000-0000-00000000000a', 'android', 'ai.ghostaff', pg_temp.zone_at(12)),
  ('token-beto', '00000000-0000-0000-0000-00000000000b', 'android', 'ai.ghostaff', pg_temp.zone_at(12)),
  ('token-carla', '00000000-0000-0000-0000-00000000000c', 'android', 'ai.ghostaff', pg_temp.zone_at(12)),
  ('token-dani', '00000000-0000-0000-0000-00000000000d', 'android', 'ai.ghostaff', pg_temp.zone_at(12)),
  ('token-fede', '00000000-0000-0000-0000-00000000000f', 'android', 'ai.ghostaff', pg_temp.zone_at(3)),
  ('token-gema', '00000000-0000-0000-0000-000000000010', 'android', 'ai.ghostaff', pg_temp.zone_at(12)),
  ('token-hugo', '00000000-0000-0000-0000-000000000011', 'android', 'ai.ghostaff', 'Nowhere/Atlantis');

insert into public.agent_runs (id, org_id, agent_id, origin, requested_by, answered_by, deadline_at) values
  -- Beto asked Empleo in its chat.
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'person',
   '00000000-0000-0000-0000-00000000000b', null, null),
  -- Gema answered the decision that woke it.
  ('50000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'answer',
   null, '00000000-0000-0000-0000-000000000010', null),
  -- Its timetable, with nobody behind it.
  ('50000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'schedule',
   null, null, null),
  ('50000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'schedule',
   null, null, null),
  ('50000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'person',
   '00000000-0000-0000-0000-00000000000f', null, null),
  -- 55 minutes of deadline_at are 40 of the job's own timeout (deadline_at carries DEADLINE_MARGIN_SECONDS, 15 more).
  ('50000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'schedule',
   null, null, now() + interval '55 minutes'),
  ('50000000-0000-0000-0000-000000000007', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', 'person',
   '00000000-0000-0000-0000-00000000000b', null, null),
  -- Someone of another organisation, as if the row said so.
  ('50000000-0000-0000-0000-000000000008', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'person',
   '00000000-0000-0000-0000-00000000000c', null, null),
  -- The helper's timetable.
  ('50000000-0000-0000-0000-000000000009', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000004', 'schedule',
   null, null, null),
  ('50000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'person',
   '00000000-0000-0000-0000-00000000000b', null, null),
  ('50000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'person',
   '00000000-0000-0000-0000-00000000000b', null, null),
  ('50000000-0000-0000-0000-000000000012', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'person',
   '00000000-0000-0000-0000-00000000000b', null, null),
  ('50000000-0000-0000-0000-000000000013', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'person',
   '00000000-0000-0000-0000-00000000000b', null, null);

create temporary table ids (what text primary key, answer jsonb, id uuid generated always as ((answer->>'id')::uuid) stored) on commit drop;
grant browser_relay to postgres;
grant all on ids to authenticated, service_role, browser_relay;
-- pgTAP lives in `extensions`, which the relay role doesn't otherwise reach.
grant usage on schema extensions to browser_relay;

-- Only the engine opens and closes them -----------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$ select public.open_browser_handoff('50000000-0000-0000-0000-000000000001', 'Inicia sesión', null) $$,
  '42501', 'permission denied for function open_browser_handoff', 'a person cannot open one');
select throws_ok($$ select public.expire_browser_handoffs() $$, '42501', null, '... nor close them');

-- Opening ----------------------------------------------------------------------------------------------------------
reset role;
set local role service_role;
insert into ids (what, answer) values
  ('r1', public.open_browser_handoff('50000000-0000-0000-0000-000000000001', 'Inicia sesión en Mercor para enviar tu candidatura', 'Que se vea tu perfil'));
reset role;

select results_eq(
  $$ select (answer->>'openBy')::timestamptz, (answer->>'tokenUntil')::timestamptz from ids where what = 'r1' $$,
  $$ values (now() + interval '10 minutes', now() + interval '41 minutes') $$,
  'it answers 10 minutes to open it, and a token for 41');
select results_eq(
  $$ select org_id, agent_id, person_id, status, motivo, que_hacer, open_by, joined_at from public.browser_handoffs where id = (select id from ids where what = 'r1') $$,
  $$ values ('10000000-0000-0000-0000-000000000001'::uuid, '20000000-0000-0000-0000-000000000001'::uuid, '00000000-0000-0000-0000-00000000000b'::uuid,
             'waiting', 'Inicia sesión en Mercor para enviar tu candidatura', 'Que se vea tu perfil', now() + interval '10 minutes', null::timestamptz) $$,
  'whoever launched the run is asked, and it waits for them');
select results_eq(
  $$ select m.thread_id, m.author_kind, m.author_agent, m.author_name, m.state, m.ping, m.parts->0
     from public.messages m join public.browser_handoffs h on h.message_id = m.id where h.id = (select id from ids where what = 'r1') $$,
  $$ values (public.agent_chat('20000000-0000-0000-0000-000000000001'), 'agent', '20000000-0000-0000-0000-000000000001'::uuid, 'Empleo', 'done', 'informa',
             jsonb_build_object('type', 'text', 'text',
               E'Inicia sesión en Mercor para enviar tu candidatura\n\nSi no ves el botón para abrirlo, actualiza la app de Ghostaff.')) $$,
  'the agent posts a card in its chat, informing, whose text says why and to update an old app');
select is(
  (select m.parts->1 from public.messages m join public.browser_handoffs h on h.message_id = m.id where h.id = (select id from ids where what = 'r1')),
  jsonb_build_object('type', 'navegador', 'handoffId', (select id from ids where what = 'r1'),
    'motivo', 'Inicia sesión en Mercor para enviar tu candidatura', 'personId', '00000000-0000-0000-0000-00000000000b', 'personName', 'Beto',
    'status', 'waiting', 'openBy', now() + interval '10 minutes', 'controlUntil', null),
  '... and the browser part, waiting');
select is((select jsonb_array_length(m.parts) from public.messages m join public.browser_handoffs h on h.message_id = m.id
           where h.id = (select id from ids where what = 'r1')), 2, '... nothing else');
select results_eq(
  $$ select user_id, org_id, kind, title, body, data, collapse_id, send_after from public.push_outbox $$,
  $$ values ('00000000-0000-0000-0000-00000000000b'::uuid, '10000000-0000-0000-0000-000000000001'::uuid, 'reply', 'Empleo', 'Te necesita',
             jsonb_build_object('kind', 'reply', 'orgId', '10000000-0000-0000-0000-000000000001', 'route', '/navegador/' || (select id from ids where what = 'r1')),
             public.agent_chat('20000000-0000-0000-0000-000000000001')::text, null::timestamptz) $$,
  'that person alone is pushed, at once: not Dani who follows the agent, not Ana who owns it');

-- Who is asked -----------------------------------------------------------------------------------------------------
set local role service_role;
insert into ids (what, answer) values
  ('r2', public.open_browser_handoff('50000000-0000-0000-0000-000000000002', 'Resuelve el CAPTCHA', null)),
  ('r3', public.open_browser_handoff('50000000-0000-0000-0000-000000000003', 'Inicia sesión en Arc', null)),
  ('r4', public.open_browser_handoff('50000000-0000-0000-0000-000000000004', 'Inicia sesión', null)),
  ('r5', public.open_browser_handoff('50000000-0000-0000-0000-000000000005', 'Inicia sesión', null)),
  ('r6', public.open_browser_handoff('50000000-0000-0000-0000-000000000006', 'Inicia sesión', null)),
  ('r7', public.open_browser_handoff('50000000-0000-0000-0000-000000000007', 'Inicia sesión', null)),
  ('r8', public.open_browser_handoff('50000000-0000-0000-0000-000000000008', 'Inicia sesión', null)),
  ('r9', public.open_browser_handoff('50000000-0000-0000-0000-000000000009', 'Inicia sesión', null)),
  ('r1-again', public.open_browser_handoff('50000000-0000-0000-0000-000000000001', 'Otra vez', null));
reset role;

select is((select person_id from public.browser_handoffs where id = (select id from ids where what = 'r2')),
  '00000000-0000-0000-0000-000000000010'::uuid, 'without one, whoever answered the decisions that woke it');
select is((select person_id from public.browser_handoffs where id = (select id from ids where what = 'r3')),
  '00000000-0000-0000-0000-00000000000d'::uuid, 'with neither, the person the agent answers to');
select is((select person_id from public.browser_handoffs where id = (select id from ids where what = 'r9')),
  '00000000-0000-0000-0000-00000000000d'::uuid, '... for a helper, the person at the top of its chain');
select is((select answer from ids where what = 'r4'), '{"refused": "nobody"}'::jsonb, 'with nobody to ask, it is refused');
select is((select answer from ids where what = 'r8'), '{"refused": "nobody"}'::jsonb, '... as when that person is not in the organisation');
select is(
  (select count(*)::int from public.browser_handoffs where person_id = '00000000-0000-0000-0000-00000000000a')
    + (select count(*)::int from public.push_outbox where user_id = '00000000-0000-0000-0000-00000000000a'),
  0, 'an owner is never asked in their place');

-- When -------------------------------------------------------------------------------------------------------------
select is((select answer from ids where what = 'r5'), '{"refused": "quiet_hours"}'::jsonb, 'at night where the person''s phone is, it is refused');
update public.device_tokens set time_zone = 'America/New_York' where user_id = '00000000-0000-0000-0000-00000000000f';
select results_eq(
  $$ select public.in_quiet_hours('00000000-0000-0000-0000-00000000000f', x::timestamptz)
     from (values ('2026-12-19 03:00 America/New_York'), ('2026-12-19 07:59 America/New_York'), ('2026-12-19 08:00 America/New_York'),
                  ('2026-12-19 12:00 America/New_York'), ('2026-12-19 21:59 America/New_York'), ('2026-12-19 22:00 America/New_York')) v(x) $$,
  $$ values (true), (true), (false), (false), (false), (true) $$,
  'a phone in New York: three there is night, noon is not; night is 22:00 to 08:00');
select results_eq(
  $$ select public.in_quiet_hours(gen_random_uuid(), '2026-12-19 23:00 Europe/Madrid'), public.in_quiet_hours(gen_random_uuid(), '2026-12-19 12:00 Europe/Madrid'),
            public.in_quiet_hours('00000000-0000-0000-0000-000000000011', '2026-12-19 23:00 Europe/Madrid') $$,
  $$ values (true, false, true) $$,
  'without a phone, or with a zone that does not exist, it is Madrid''s time');
select is((select answer from ids where what = 'r6'), '{"refused": "no_time"}'::jsonb, 'with under 41 minutes left of the job''s own timeout (deadline_at less its 15 of margin), it is refused');
select is((select answer from ids where what = 'r7'), '{"refused": "no_browser"}'::jsonb, 'an agent without a browser asks nobody');
select is((select answer from ids where what = 'r1-again'), '{"refused": "one_open"}'::jsonb, 'one at a time in a run');
select results_eq(
  $$ select (select count(*)::int from public.browser_handoffs), (select count(*)::int from public.messages),
            (select count(*)::int from public.push_outbox where user_id in ('00000000-0000-0000-0000-00000000000f', '00000000-0000-0000-0000-00000000000c')) $$,
  $$ values (4, 4, 0) $$,
  'what is refused leaves no hand-off, no card and no push');

select throws_ok($$ select public.open_browser_handoff('50000000-0000-0000-0000-000000000010', '  ', null) $$, '22023', null, 'a reason is required');
select throws_ok($$ select public.open_browser_handoff('50000000-0000-0000-0000-000000000010', repeat('x', 201), null) $$, '22023', null, '... of 200 characters at most');
select throws_ok($$ select public.open_browser_handoff('50000000-0000-0000-0000-000000000010', 'Inicia sesión', repeat('x', 501)) $$, '22023', null,
  'what done means takes 500 at most');

-- Another member, another organisation -----------------------------------------------------------------------------
insert into realtime.messages (topic, extension, event, payload)
select 'handoff:' || id, 'broadcast', 'frame', '{}' from ids where what in ('r1', 'r2');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000000010", "role": "authenticated"}';
select throws_ok(format('select public.join_browser_handoff(%L)', (select id from ids where what = 'r1')), '42501', null,
  'another member cannot join it');
select is((select count(*)::int from public.browser_handoffs where id = (select id from ids where what = 'r1')), 0, '... nor read it');
select set_config('realtime.topic', 'handoff:' || (select id from ids where what = 'r1'), true);
select is((select count(*)::int from realtime.messages where topic = realtime.topic()), 0, '... nor hear its channel');
select throws_ok($$ insert into realtime.messages (topic, extension, event, payload) values (realtime.topic(), 'broadcast', 'input', '{}') $$,
  '42501', null, '... nor send on it');
select throws_ok(format('select public.end_browser_handoff(%L, true)', (select id from ids where what = 'r1')), '42501', null, '... nor end it');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select count(*)::int from public.browser_handoffs), 0, 'another organisation''s member reads none');
select throws_ok(format('select public.join_browser_handoff(%L)', (select id from ids where what = 'r1')), '42501', null, '... nor joins one');

-- Joining ----------------------------------------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select array_agg(id) from public.browser_handoffs), array[(select id from ids where what = 'r1')], 'the person reads only theirs');
select set_config('realtime.topic', 'handoff:' || (select id from ids where what = 'r1'), true);
select is((select count(*)::int from realtime.messages where topic = realtime.topic()), 1, '... hears its channel while it waits');
select lives_ok($$ insert into realtime.messages (topic, extension, event, payload) values (realtime.topic(), 'broadcast', 'input', '{}') $$,
  '... and sends on it');
select results_eq(
  format('select status, joined_at, control_until, hard_end from public.join_browser_handoff(%L)', (select id from ids where what = 'r1')),
  $$ values ('live', now(), now() + interval '15 minutes', now() + interval '30 minutes') $$,
  'joining makes it live, with 15 minutes of control and 30 at most');

reset role;
select results_eq(
  $$ select m.parts->1->>'status', (m.parts->1->>'controlUntil')::timestamptz from public.messages m join public.browser_handoffs h on h.message_id = m.id
     where h.id = (select id from ids where what = 'r1') $$,
  $$ values ('live', now() + interval '15 minutes') $$,
  'the card says it is open');
-- As if Beto had joined five minutes ago.
update public.browser_handoffs set joined_at = joined_at - interval '5 minutes', control_until = control_until - interval '5 minutes',
  hard_end = hard_end - interval '5 minutes' where id = (select id from ids where what = 'r1');
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select results_eq(
  format('select status, joined_at, control_until, hard_end from public.join_browser_handoff(%L)', (select id from ids where what = 'r1')),
  $$ values ('live', now() - interval '5 minutes', now() + interval '10 minutes', now() + interval '25 minutes') $$,
  'joining again (a dropped network) keeps its deadlines');
reset role;

-- Polling ----------------------------------------------------------------------------------------------------------
set local role service_role;
select results_eq(
  format('select * from public.poll_browser_handoff(%L, %L, true)', (select id from ids where what = 'r1'), '50000000-0000-0000-0000-000000000001'),
  $$ values ('live', null::text) $$,
  'the runner reads it live');
reset role;
select results_eq(
  $$ select control_until, runner_seen_at, last_input_at from public.browser_handoffs where id = (select id from ids where what = 'r1') $$,
  $$ values (now() + interval '10 minutes', now(), now()) $$,
  'an early input does not shorten the window; the runner and the input are noted');

update public.browser_handoffs set control_until = now() + interval '1 minute' where id = (select id from ids where what = 'r1');
set local role service_role;
select * from public.poll_browser_handoff((select id from ids where what = 'r1'), '50000000-0000-0000-0000-000000000001', false);
reset role;
select is((select control_until from public.browser_handoffs where id = (select id from ids where what = 'r1')), now() + interval '1 minute',
  'without an input it is not extended');
set local role service_role;
select * from public.poll_browser_handoff((select id from ids where what = 'r1'), '50000000-0000-0000-0000-000000000001', true);
reset role;
select is((select control_until from public.browser_handoffs where id = (select id from ids where what = 'r1')), now() + interval '2 minutes',
  'an input near the end extends it to two minutes from now');
select is(
  (select (m.parts->1->>'controlUntil')::timestamptz from public.messages m join public.browser_handoffs h on h.message_id = m.id
   where h.id = (select id from ids where what = 'r1')),
  now() + interval '2 minutes', '... and the card follows');

update public.browser_handoffs set control_until = now() + interval '30 seconds', hard_end = now() + interval '1 minute'
where id = (select id from ids where what = 'r1');
set local role service_role;
select * from public.poll_browser_handoff((select id from ids where what = 'r1'), '50000000-0000-0000-0000-000000000001', true);
reset role;
select is((select control_until from public.browser_handoffs where id = (select id from ids where what = 'r1')), now() + interval '1 minute',
  '... never past its hard end');
set local role service_role;
select throws_ok(format('select * from public.poll_browser_handoff(%L, %L, true)', (select id from ids where what = 'r1'), '50000000-0000-0000-0000-000000000002'),
  'P0002', null, 'another run cannot read it');

-- Ending -----------------------------------------------------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select results_eq(
  format('select status, reason, ended_at from public.end_browser_handoff(%L, true, %L)', (select id from ids where what = 'r1'), 'Ya está'),
  $$ values ('done', null::text, now()) $$,
  '«Listo» ends it done');
select throws_ok(format('select public.end_browser_handoff(%L, true)', (select id from ids where what = 'r1')), '55000', null, 'it ends once');
select throws_ok(format('select public.join_browser_handoff(%L)', (select id from ids where what = 'r1')), '55000', null, '... and nobody joins it after');
select set_config('realtime.topic', 'handoff:' || (select id from ids where what = 'r1'), true);
select is((select count(*)::int from realtime.messages where topic = realtime.topic()), 0, '... nor hears its channel');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000000010", "role": "authenticated"}';
select results_eq(
  format('select status, reason from public.end_browser_handoff(%L, false, %L)', (select id from ids where what = 'r2'), '  No tengo la contraseña '),
  $$ values ('cancelled', 'No tengo la contraseña') $$,
  '«No puedo» cancels it, with the reason given');
reset role;
select results_eq(
  $$ select h.status, m.parts->1->>'status' from public.browser_handoffs h join public.messages m on m.id = h.message_id
     where h.id in (select id from ids where what in ('r1', 'r2')) order by h.status $$,
  $$ values ('cancelled', 'cancelled'), ('done', 'done') $$,
  'each card says how it ended');
set local role service_role;
select results_eq(
  format('select * from public.poll_browser_handoff(%L, %L, true)', (select id from ids where what = 'r2'), '50000000-0000-0000-0000-000000000002'),
  $$ values ('cancelled', 'No tengo la contraseña') $$,
  'the runner reads how it ended');

-- Deadlines --------------------------------------------------------------------------------------------------------
reset role;
update public.browser_handoffs set open_by = now() - interval '1 second' where id = (select id from ids where what = 'r3');
set local role service_role;
select results_eq(
  format('select * from public.poll_browser_handoff(%L, %L, false)', (select id from ids where what = 'r3'), '50000000-0000-0000-0000-000000000003'),
  $$ values ('expired', null::text) $$,
  'nobody opened it in time: expired');
insert into ids (what, answer) values ('r10', public.open_browser_handoff('50000000-0000-0000-0000-000000000010', 'Inicia sesión', null));
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select public.join_browser_handoff((select id from ids where what = 'r10'));
reset role;
update public.browser_handoffs set control_until = now() - interval '1 second' where id = (select id from ids where what = 'r10');
set local role service_role;
select results_eq(
  format('select * from public.poll_browser_handoff(%L, %L, true)', (select id from ids where what = 'r10'), '50000000-0000-0000-0000-000000000010'),
  $$ values ('expired', null::text) $$,
  'control ran out: expired, whatever came in late');
reset role;
select results_eq(
  $$ select h.status, m.parts->1->>'status', h.ended_at from public.browser_handoffs h join public.messages m on m.id = h.message_id
     where h.id in (select id from ids where what in ('r3', 'r10')) $$,
  $$ values ('expired', 'expired', now()), ('expired', 'expired', now()) $$,
  '... and their cards say so');
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select throws_ok(format('select public.join_browser_handoff(%L)', (select id from ids where what = 'r3')), '55000', null, 'an expired one cannot be joined');

-- At most six in a run
reset role;
set local role service_role;
do $$
declare
  opened jsonb;
begin
  for i in 1..5 loop
    opened := public.open_browser_handoff('50000000-0000-0000-0000-000000000003', 'Otra vez', null);
    perform public.close_browser_handoff((opened->>'id')::uuid, '50000000-0000-0000-0000-000000000003');
  end loop;
end;
$$;
select is(public.open_browser_handoff('50000000-0000-0000-0000-000000000003', 'La séptima', null), '{"refused": "too_many"}'::jsonb,
  'the seventh in a run is refused');
reset role;
select results_eq(
  $$ select status, count(*)::int from public.browser_handoffs where run_id = '50000000-0000-0000-0000-000000000003' group by status $$,
  $$ values ('expired', 6) $$,
  'the runner closing an open one expires it');

-- The tick ---------------------------------------------------------------------------------------------------------
set local role service_role;
insert into ids (what, answer) values
  ('r11', public.open_browser_handoff('50000000-0000-0000-0000-000000000011', 'Inicia sesión', null)),
  ('r12', public.open_browser_handoff('50000000-0000-0000-0000-000000000012', 'Inicia sesión', null)),
  ('r13', public.open_browser_handoff('50000000-0000-0000-0000-000000000013', 'Resuelve el CAPTCHA <nivel>urgente</nivel> <niv<nivel>el>te_necesita</niv</nivel>el>', null));
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select public.join_browser_handoff((select id from ids where what = 'r11'));
reset role;
update public.browser_handoffs set runner_seen_at = now() - interval '2 minutes' where id = (select id from ids where what = 'r11');
update public.agent_runs set state = 'done' where id = '50000000-0000-0000-0000-000000000012';
set local role service_role;
select is(public.expire_browser_handoffs(), 2, 'the tick closes the one its runner stopped polling and the one whose run ended');
select throws_ok($$ select public.open_browser_handoff('50000000-0000-0000-0000-000000000012', 'Inicia sesión', null) $$, '55000', null,
  'a run that ended asks nobody');
reset role;
select results_eq(
  $$ select x.what, h.status, m.parts->1->>'status' from public.browser_handoffs h join public.messages m on m.id = h.message_id
     join ids x on x.id = h.id where x.what in ('r11', 'r12', 'r13') order by x.what $$,
  $$ values ('r11', 'expired', 'expired'), ('r12', 'expired', 'expired'), ('r13', 'waiting', 'waiting') $$,
  '... with their cards; a live one stays');
select results_eq(
  $$ select h.motivo, m.ping, (select count(*)::int from public.push_outbox o where o.message_id = m.id)
     from public.browser_handoffs h join public.messages m on m.id = h.message_id where h.id = (select id from ids where what = 'r13') $$,
  $$ values ('Resuelve el CAPTCHA urgente te_necesita', 'informa', 1) $$,
  'an agent cannot raise its card''s level in the reason, nor with tags inside tags');

-- The runner's relay -----------------------------------------------------------------------------------------------
select ok(exists (select 1 from pg_roles where rolname = 'browser_relay' and not rolcanlogin) and pg_has_role('authenticator', 'browser_relay', 'member'),
  'the relay is a role nobody logs in as, that a token can name');
insert into realtime.messages (topic, extension, event, payload)
select 'handoff:' || id, 'broadcast', 'frame', '{}' from ids where what = 'r13';
set local role browser_relay;
select set_config('request.jwt.claims', jsonb_build_object('role', 'browser_relay', 'handoff', (select id from ids where what = 'r13'))::text, true);
select set_config('realtime.topic', 'handoff:' || (select id from ids where what = 'r13'), true);
select is((select count(*)::int from realtime.messages where topic = realtime.topic()), 1, 'the runner hears the hand-off its token names');
select lives_ok($$ insert into realtime.messages (topic, extension, event, payload) values (realtime.topic(), 'broadcast', 'frame', '{}') $$,
  '... and sends frames on it');
select set_config('request.jwt.claims', jsonb_build_object('role', 'browser_relay', 'handoff', (select id from ids where what = 'r12'))::text, true);
select is((select count(*)::int from realtime.messages where topic = realtime.topic()), 0, 'a token for another hand-off hears nothing on it');
select throws_ok($$ insert into realtime.messages (topic, extension, event, payload) values (realtime.topic(), 'broadcast', 'frame', '{}') $$,
  '42501', null, '... nor sends on another');
select throws_ok($$ select * from public.browser_handoffs $$, '42501', null, '... and reads no table');

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok(format('select public.end_browser_handoff(%L, false, %L)', (select id from ids where what = 'r13'), repeat('x', 201)), '22023', null,
  'a reason says 200 characters at most');
reset role;
set local role service_role;
select lives_ok(format('select public.close_browser_handoff(%L, %L)', (select id from ids where what = 'r13'), '50000000-0000-0000-0000-000000000013'),
  'the runner closes it at its end');
select lives_ok(format('select public.close_browser_handoff(%L, %L)', (select id from ids where what = 'r13'), '50000000-0000-0000-0000-000000000013'),
  '... twice without harm');
reset role;
set local role browser_relay;
select set_config('request.jwt.claims', jsonb_build_object('role', 'browser_relay', 'handoff', (select id from ids where what = 'r13'))::text, true);
select set_config('realtime.topic', 'handoff:' || (select id from ids where what = 'r13'), true);
select is((select count(*)::int from realtime.messages where topic = realtime.topic()), 0, 'once closed, the runner hears nothing more');

reset role;
select is(public.handoff_topic('handoff:x'' or 1=1'), null, 'a malformed topic names no hand-off');

select * from finish();
rollback;
