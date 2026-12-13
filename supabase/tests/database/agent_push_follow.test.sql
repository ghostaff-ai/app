-- Whose agents tell you what they say (20261212400000_agent_push_follow.sql): by default only the agents
-- that answer to you; any other you switch on yourself, and yours you may switch off. Opening a chat no
-- longer signs you up; being @mentioned still reaches you. Only your own choice, for an agent you may see.
begin;
select plan(15);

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

insert into public.agents (id, org_id, name, ghost, department, member_default, created_by) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Redes', 'redes', 'marketing', 'read', '00000000-0000-0000-0000-00000000000a'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Cuentas', 'finanzas', 'finanzas', 'none', '00000000-0000-0000-0000-00000000000a');

insert into public.device_tokens (user_id, token, platform, bundle_id, time_zone) values
  ('00000000-0000-0000-0000-00000000000a', 'tok-ana', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid'),
  ('00000000-0000-0000-0000-00000000000b', 'tok-bea', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid'),
  ('00000000-0000-0000-0000-00000000000d', 'tok-dani', 'android', 'ai.ghostaff.app.dev', 'Europe/Madrid');

insert into public.threads (id, org_id, agent_id, title, kind) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Redes', 'agent');

-- Redes says, unasked, that it needs someone (agent_ping_levels: what follows an agent hears); returns who it queued a push for.
create function pg_temp.told(said text default '') returns uuid[] language plpgsql security definer as $$
declare
  mid uuid := gen_random_uuid();
begin
  insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts, state, ping)
  values (mid, '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent',
          '20000000-0000-0000-0000-000000000001', 'Redes', jsonb_build_array(jsonb_build_object('type', 'text', 'text', said)), 'done', 'te_necesita');
  return (select coalesce(array_agg(o.user_id order by o.user_id), '{}') from public.push_outbox o where o.message_id = mid);
end;
$$;

select is(pg_temp.told(), '{00000000-0000-0000-0000-00000000000a}'::uuid[],
  'an agent tells the person it answers to, and nobody else');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select public.mark_thread_read('30000000-0000-0000-0000-000000000001');
reset role;
select is(pg_temp.told(), '{00000000-0000-0000-0000-00000000000a}'::uuid[],
  '... opening its chat does not sign someone else up');

set local role authenticated;
select lives_ok($$ select public.set_agent_follow('20000000-0000-0000-0000-000000000001', true) $$,
  'a member switches on an agent that is not theirs');
select results_eq($$ select agent_id, follows from public.push_follows $$,
  $$ values ('20000000-0000-0000-0000-000000000001'::uuid, true) $$, '... and reads her own choice');
reset role;
select is(pg_temp.told(), '{00000000-0000-0000-0000-00000000000a,00000000-0000-0000-0000-00000000000b}'::uuid[],
  '... and hears it from then on');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select is((select count(*) from public.push_follows), 0::bigint, 'nobody reads someone else''s choices');
select throws_ok($$ insert into public.push_follows (user_id, org_id, agent_id, follows)
  values ('00000000-0000-0000-0000-00000000000d', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', true) $$,
  '42501', null, '... nor writes the table but through set_agent_follow');
select throws_ok($$ select public.set_agent_follow('20000000-0000-0000-0000-000000000002', true) $$,
  '42501', null, 'nobody hears an agent hidden from them');
select throws_ok($$ select public.set_agent_follow('20000000-0000-0000-0000-000000000001', null) $$,
  '22023', null, 'on or off, never null');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok($$ select public.set_agent_follow('20000000-0000-0000-0000-000000000001', true) $$,
  '42501', null, 'another organisation''s owner cannot hear its agents');

reset role;
select is(pg_temp.told('Lo ha preguntado @Dani'),
  '{00000000-0000-0000-0000-00000000000a,00000000-0000-0000-0000-00000000000b,00000000-0000-0000-0000-00000000000d}'::uuid[],
  'whoever it @mentions hears it too');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select lives_ok($$ select public.set_agent_follow('20000000-0000-0000-0000-000000000001', false) $$,
  'its own person switches it off');
reset role;
select is(pg_temp.told(), '{00000000-0000-0000-0000-00000000000b}'::uuid[], '... and no longer hears it');

-- It answers to Dani now: she hears it without choosing; Ana's and Bea's own choices stay.
set local role authenticated;
select public.set_agent_reports_to('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d');
reset role;
select is(pg_temp.told(), '{00000000-0000-0000-0000-00000000000b,00000000-0000-0000-0000-00000000000d}'::uuid[],
  'a new person it answers to hears it by default');

-- Bea switches off its replies (push_settings): following it does not override that.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select public.set_push_switch('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'reply', false);
reset role;
select is(pg_temp.told(), '{00000000-0000-0000-0000-00000000000d}'::uuid[], 'a switched-off reply still holds for a follower');

select * from finish();
rollback;
