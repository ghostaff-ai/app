-- When an agent pings a person (20261213900000_agent_ping_levels.sql): the level an agent names in its text is
-- taken out and kept, a finished message without one gets its default, and only `contesta` (whoever asked) and
-- `te_necesita` (whoever follows the agent too, held at night) push. A failure tells only who was waiting; three
-- unasked failures in a row tell the owners once; a decision due within a day tells at once, once; the daily
-- summary counts the news nobody was told of. Another organisation's member never hears any of it.
begin;
select plan(32);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'ola@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'dani@example.com');

insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');

insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'member', 'Dani'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Ola');

-- Redes answers to Bea: she follows it. Ana and Dani don't.
insert into public.agents (id, org_id, name, ghost, department, member_default, created_by, reports_to) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Redes', 'redes', 'marketing', 'talk',
   '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b');

insert into public.device_tokens (user_id, token, platform, bundle_id, time_zone) values
  ('00000000-0000-0000-0000-00000000000a', 'tok-ana', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid'),
  ('00000000-0000-0000-0000-00000000000b', 'tok-bea', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid'),
  ('00000000-0000-0000-0000-00000000000c', 'tok-ola', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid'),
  ('00000000-0000-0000-0000-00000000000d', 'tok-dani', 'android', 'ai.ghostaff.app.dev', 'Nowhere/Atlantis');

insert into public.threads (id, org_id, agent_id, title, kind) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Redes', 'agent');

-- Dani asks Redes something.
insert into public.messages (id, thread_id, org_id, author_kind, author_user, author_name, parts, state) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
   'person', '00000000-0000-0000-0000-00000000000d', 'Dani', '[{"type": "text", "text": "¿Cómo va el reel?"}]', 'done');

-- Redes says `said`, finished (`state`), answering Dani or unasked; returns the message.
create function pg_temp.says(said text, asked boolean, state text default 'done') returns uuid language plpgsql as $$
declare
  mid uuid := gen_random_uuid();
begin
  insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, reply_to)
  values (mid, '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent',
          '20000000-0000-0000-0000-000000000001', 'Redes', jsonb_build_array(jsonb_build_object('type', 'text', 'text', said)), state,
          case when asked then '40000000-0000-0000-0000-000000000001'::uuid end);
  return mid;
end;
$$;
create function pg_temp.told(mid uuid) returns text[] language sql as $$
  select coalesce(array_agg(m.display_name || ':' || o.body order by m.display_name), '{}')
  from public.push_outbox o join public.memberships m on m.user_id = o.user_id and m.org_id = o.org_id
  where o.message_id = mid;
$$;

create temporary table ids (name text primary key, id uuid) on commit drop;

-- The level -------------------------------------------------------------------------------------------------------

insert into ids values ('needs', pg_temp.says(E'¿Publico el reel hoy?\n<nivel>te necesita</nivel>', false));
select is((select parts->0->>'text' from public.messages where id = (select id from ids where name = 'needs')), '¿Publico el reel hoy?',
  'the level is taken out of what the agent wrote');
select is((select ping from public.messages where id = (select id from ids where name = 'needs')), 'te_necesita', '... and kept');

insert into ids values ('writing', pg_temp.says('Estoy en ello <nivel>te_nec', false, 'working'));
select is((select parts->0->>'text' from public.messages where id = (select id from ids where name = 'writing')), 'Estoy en ello',
  'a level still being written never shows in the chat');
select is((select ping from public.messages where id = (select id from ids where name = 'writing')), null, '... and a working reply has none yet');
update public.messages set state = 'done', finished_at = now() where id = (select id from ids where name = 'writing');
select is((select ping from public.messages where id = (select id from ids where name = 'writing')), 'informa',
  'an unasked message that names none ends as news');

insert into ids values ('answer', pg_temp.says('Va bien, sale el viernes.', true));
select is((select ping from public.messages where id = (select id from ids where name = 'answer')), 'contesta',
  'an answer to a person that names none ends as one');

-- Who is told -----------------------------------------------------------------------------------------------------

select is(pg_temp.told((select id from ids where name = 'answer')), array['Dani:Te ha contestado'],
  'an answer tells only who asked, not who follows the agent');
select is(pg_temp.told((select id from ids where name = 'needs')), array['Bea:Te necesita'],
  'what needs someone tells whoever follows the agent');
select is(pg_temp.told(pg_temp.says(E'Necesito tu OK, @Ana\n<nivel>te_necesita</nivel>', true)),
  array['Ana:Te necesita', 'Bea:Te necesita', 'Dani:Te necesita'], '... and who asked, and who it names');
select is(pg_temp.told((select id from ids where name = 'writing')), '{}'::text[], 'news tells nobody');
select is(pg_temp.told(pg_temp.says(E'Hecho, @Ana\n<nivel>informa</nivel>', true)), '{}'::text[],
  '... not even who asked, nor who it names, when the agent says it is news');
select is(pg_temp.told(pg_temp.says('No he podido acabar.', false, 'failed')), '{}'::text[],
  'a failure nobody was waiting for tells nobody');
select is(pg_temp.told(pg_temp.says('No he podido acabar.', true, 'failed')), array['Dani:No ha podido acabar'],
  '... and one somebody was waiting for tells only them');
select is((select count(*) from public.push_outbox where user_id = '00000000-0000-0000-0000-00000000000c'), 0::bigint,
  'another organisation''s owner hears none of it');

select is(pg_temp.told(public.post_in_thread_answering('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
  'Ya lo tengo.', '00000000-0000-0000-0000-00000000000d')), array['Dani:Te ha contestado'],
  'a run someone asked for from a chat answers them there, and tells them');
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$ select public.post_in_thread_answering('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'x', '00000000-0000-0000-0000-00000000000a') $$,
  '42501', null, '... and only the engine may post that way');
reset role;

-- The night -------------------------------------------------------------------------------------------------------

select is(public.push_hold_until('00000000-0000-0000-0000-00000000000a', '2026-12-13 23:30 Europe/Madrid'),
  '2026-12-14 09:00 Europe/Madrid'::timestamptz, 'what needs someone at 23:30 waits for their summary''s hour, the next morning');
select is(public.push_hold_until('00000000-0000-0000-0000-00000000000a', '2026-12-14 03:00 Europe/Madrid'),
  '2026-12-14 09:00 Europe/Madrid'::timestamptz, '... at 3:00, for that same morning');
select is(public.push_hold_until('00000000-0000-0000-0000-00000000000a', '2026-12-14 12:00 Europe/Madrid'), null,
  '... and in the day it goes now');
select is(public.push_hold_until('00000000-0000-0000-0000-00000000000d', '2026-12-14 03:00 Europe/Madrid'),
  '2026-12-14 09:00 Europe/Madrid'::timestamptz, 'a time zone the database does not know reads as Madrid');
insert into public.push_preferences (user_id, daily_hour) values ('00000000-0000-0000-0000-00000000000a', 7);
select is(public.push_hold_until('00000000-0000-0000-0000-00000000000a', '2026-12-14 06:00 Europe/Madrid'),
  '2026-12-14 07:00 Europe/Madrid'::timestamptz, 'the hour is the person''s own');

update public.push_outbox set send_after = now() + interval '3 hours';
insert into public.push_outbox (user_id, org_id, kind, title, body, collapse_id, created_at, send_after) values
  ('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', 'notice', 'Redes', 'Te necesita', 'held-since-night',
   now() - interval '8 hours', now() - interval '10 minutes');
update public.push_outbox set created_at = now() - interval '8 hours', send_after = now() - interval '10 minutes'
where message_id = (select id from ids where name = 'needs');
select is((select array_agg(c.body order by c.body) from public.claim_pushes(100) c), array['Te necesita', 'Te necesita'],
  'a held push waits for its hour, and is not stale for being queued at night');
select is((select outcome from public.push_outbox where message_id = (select id from ids where name = 'needs')), null,
  '... the reply among them too');

-- Three failures in a row -----------------------------------------------------------------------------------------

create function pg_temp.fails(asked boolean) returns void language sql as $$
  insert into public.agent_runs (org_id, agent_id, origin, state, requested_by, started_at)
  values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
          case when asked then 'person' else 'schedule' end, 'running',
          case when asked then '00000000-0000-0000-0000-00000000000d'::uuid end, clock_timestamp());
  update public.agent_runs set state = 'failed', finished_at = clock_timestamp() where state = 'running';
$$;
create function pg_temp.streak_told() returns text[] language sql as $$
  select coalesce(array_agg(m.display_name order by o.created_at, m.display_name), '{}')
  from public.push_outbox o join public.memberships m on m.user_id = o.user_id and m.org_id = o.org_id
  where o.kind = 'notice' and o.collapse_id like 'fails:%';
$$;
select pg_temp.fails(false);
select pg_temp.fails(false);
select is(pg_temp.streak_told(), '{}'::text[], 'two failures in a row tell nobody');
select pg_temp.fails(false);
select is(pg_temp.streak_told(), array['Ana'], 'the third tells the owners, and only them');
select pg_temp.fails(false);
select is(pg_temp.streak_told(), array['Ana'], '... once: the fourth tells nobody again');
select pg_temp.fails(true);
select pg_temp.fails(false);
select pg_temp.fails(false);
select pg_temp.fails(false);
select is(pg_temp.streak_told(), array['Ana', 'Ana'], 'a run someone asked for ends a streak: three more tell again');

-- A decision due within a day -------------------------------------------------------------------------------------

insert into public.decisions (org_id, agent_id, record_id, source_path, area, kind, question, context, proposed_by, created_on, due_on) values
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'viral-domingo', 'por-decidir/viral-domingo.yaml',
   'redes', 'viral', '¿Sale el viral?', 'ctx', 'redes', '2026-12-12', (now() at time zone 'Europe/Madrid')::date + 1),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'mas-tarde', 'por-decidir/mas-tarde.yaml',
   'redes', 'viral', '¿Y este?', 'ctx', 'redes', '2026-12-12', (now() at time zone 'Europe/Madrid')::date + 5);
select is(public.queue_due_decisions(), 1, 'a decision due tomorrow tells at once, one due later does not');
select is((select array_agg(o.user_id::text || ':' || o.body) from public.push_outbox o where o.collapse_id like 'due:%'),
  array['00000000-0000-0000-0000-00000000000b:Te necesita'], '... to whoever follows its agent');
select is(public.queue_due_decisions(), 0, '... and only once');

-- The summary's news ----------------------------------------------------------------------------------------------

select is((select news || ':' || news_agent from public.daily_push_candidates()
           where user_id = '00000000-0000-0000-0000-00000000000b'), '3:Redes',
  'the summary counts the news nobody was told of, from the agents a person follows, with its agent''s name');
insert into public.thread_reads (thread_id, user_id, org_id, read_at)
values ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', now() + interval '1 minute');
select is((select news from public.daily_push_candidates() where user_id = '00000000-0000-0000-0000-00000000000b'), 0,
  '... and none once read');

select * from finish();
rollback;
