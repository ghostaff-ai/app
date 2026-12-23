-- Searching a whole chat (20261224200000_search_messages.sql): what it finds, in what order, and that whoever may not
-- read the chat finds nothing in it.
begin;
select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');
insert into public.agents (id, org_id, name, ghost, department, member_default) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Finanzas', 'finanzas', 'finanzas', 'none'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Ventas', 'base', 'marketing', 'none');
insert into public.threads (id, org_id, kind, agent_id, title) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent', '20000000-0000-0000-0000-000000000001', 'Finanzas'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'agent', '20000000-0000-0000-0000-000000000002', 'Ventas');

create function pg_temp.say(n integer, parts jsonb, at timestamptz, thread uuid default '30000000-0000-0000-0000-000000000001') returns void language sql as $$
  insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, created_at)
  values (('40000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, thread, '10000000-0000-0000-0000-000000000001', 'agent',
    case thread when '30000000-0000-0000-0000-000000000001' then '20000000-0000-0000-0000-000000000001'::uuid else '20000000-0000-0000-0000-000000000002'::uuid end,
    'Finanzas', parts, at);
$$;
select pg_temp.say(1, '[{"type":"text","text":"La clave del almacén está en el cajón de Íñigo"}]', '2026-12-01 10:00+00');
select pg_temp.say(2, '[{"type":"voice","path":"cajon.m4a","mediaType":"audio/mp4","durationMs":1,"transcription":"done"},{"type":"text","text":"Abrí el CAJÓN del almacén"}]', '2026-12-02 10:00+00');
select pg_temp.say(3, '[{"type":"text","text":"Subimos un 10% el pan"},{"type":"text","text":"desde enero"}]', '2026-12-03 10:00+00');
select pg_temp.say(4, '[{"type":"text","text":"Otro cajón"}]', '2026-12-04 10:00+00');
select pg_temp.say(5, '[{"type":"text","text":"Otro cajón, a la vez"}]', '2026-12-04 10:00+00');
select pg_temp.say(6, '[{"type":"text","text":"El cajón borrado"}]', '2026-12-05 10:00+00');
select pg_temp.say(7, '[{"type":"document","path":"o/t/cajon.pdf","mediaType":"application/pdf","name":"cajon.pdf","size":1}]', '2026-12-06 10:00+00');
select pg_temp.say(8, '[{"type":"text","text":"El cajón de Ventas"}]', '2026-12-07 10:00+00', '30000000-0000-0000-0000-000000000002');
update public.messages set deleted_at = now() where id = '40000000-0000-0000-0000-000000000006';

-- What a search in Finanzas's chat finds, as the messages' numbers.
create function pg_temp.finds(query text, before_at timestamptz default null, before_n integer default null, max_found integer default 30) returns integer[] language sql as $$
  select coalesce(array_agg(right(f.id::text, 12)::integer order by f.ordinality), '{}')
  from public.search_messages('30000000-0000-0000-0000-000000000001', query, before_at, ('40000000-0000-0000-0000-' || lpad(before_n::text, 12, '0'))::uuid, max_found) with ordinality f;
$$;

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is(pg_temp.finds('cajon'), '{5,4,2,1}', 'newest first, transcripts included; not a deleted message, a file''s name or another chat');
select is(pg_temp.finds('INIGO clave'), '{1}', 'in any order, whatever the accents and capitals');
select is(pg_temp.finds('cajón almacén'), '{2,1}', 'written with accents too');
select is(pg_temp.finds(U&'caj\006F\0301n clave'), '{1}', 'and with an accent typed apart from its letter');
select is(pg_temp.finds('cajon enero'), '{}', 'every word has to be there');
select is(pg_temp.finds('enero pan'), '{3}', 'across the message''s parts');
select is(pg_temp.finds('10%'), '{3}', 'a % is a %');
select is(pg_temp.finds('1_%'), '{}', 'and not a wildcard');
select is(pg_temp.finds('   '), '{}', 'nothing asked, nothing found');
select is(pg_temp.finds('cajon', null, null, 1), '{5}', 'a page');
select is(pg_temp.finds('cajon', '2026-12-04 10:00+00', 5, 2), '{4,2}', 'and the next, with one of the same moment');
select is(pg_temp.finds('cajon', '2026-12-04 10:00+00'), '{5,4,2,1}', 'from a moment, that moment included');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is(pg_temp.finds('cajon'), '{}', 'a member with «Nada» on the agent finds nothing');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is(pg_temp.finds('cajon'), '{}', 'nor another organisation''s member');

reset role;
select is((select prosecdef from pg_proc where oid = 'public.search_messages(uuid, text, timestamptz, uuid, integer)'::regprocedure), false, 'it reads under the messages'' own policy');
select is(has_function_privilege('anon', 'public.search_messages(uuid, text, timestamptz, uuid, integer)', 'execute'), false, 'nobody signed out may ask');
select is(has_function_privilege('authenticated', 'public.search_messages(uuid, text, timestamptz, uuid, integer)', 'execute'), true, 'whoever is signed in may');

select * from finish();
rollback;
