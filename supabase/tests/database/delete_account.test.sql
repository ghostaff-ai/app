-- Deleting an account (20261223672000_delete_account.sql): only its person, right after signing in; what they leave and
-- what closes with it; bringing it back; and on the day, what goes, what is renamed and what stays.
begin;
select plan(104);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'Bea@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carlos@example.com');
insert into public.profiles (user_id, full_name) values
  ('00000000-0000-0000-0000-00000000000a', 'Ana'), ('00000000-0000-0000-0000-00000000000b', 'Bea')
on conflict (user_id) do update set full_name = excluded.full_name;
-- 1: Ana and Bea own it, with Carlos. 2: Bea alone. 3: Bea the only owner, with Carlos. 4: Ana's; Bea was invited.
insert into public.organizations (id, slug, name, created_by) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería', '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-000000000002', 'sola', 'Sola', '00000000-0000-0000-0000-00000000000b'),
  ('10000000-0000-0000-0000-000000000003', 'taller', 'Taller', '00000000-0000-0000-0000-00000000000b'),
  ('10000000-0000-0000-0000-000000000004', 'otra', 'Otra', '00000000-0000-0000-0000-00000000000a');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'owner', 'Bea'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000c', 'member', 'Carlos'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'owner', 'Bea'),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000b', 'owner', 'Bea'),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000c', 'member', 'Carlos'),
  ('10000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana');
insert into public.invitations (org_id, email, role, invited_by, invited_by_name, accepted_at) values
  ('10000000-0000-0000-0000-000000000004', 'bea@example.com', 'member', '00000000-0000-0000-0000-00000000000a', 'Ana', null),
  ('10000000-0000-0000-0000-000000000001', 'bea@example.com', 'owner', '00000000-0000-0000-0000-00000000000a', 'Ana', now()),
  ('10000000-0000-0000-0000-000000000001', 'nueva@example.com', 'member', '00000000-0000-0000-0000-00000000000b', 'Bea', null);
insert into public.agents (id, org_id, name, ghost, department, reports_to) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Caja', 'base', 'finanzas', '00000000-0000-0000-0000-00000000000b');
insert into public.threads (id, org_id, agent_id, title) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'x');
insert into public.messages (id, thread_id, org_id, author_kind, author_user, author_agent, author_name, parts) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'person', '00000000-0000-0000-0000-00000000000b', null, 'Bea', '[{"type":"text","text":"hola"}]'),
  ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'person', '00000000-0000-0000-0000-00000000000a', null, 'Ana',
   '[{"type":"quote","messageId":"40000000-0000-0000-0000-000000000001","authorName":"Bea","kind":"text","text":"hola"},{"type":"text","text":"vale"}]'),
  ('40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'person', '00000000-0000-0000-0000-00000000000c', null, 'Carlos',
   '[{"type":"quote","messageId":"40000000-0000-0000-0000-000000000002","authorName":"Ana","kind":"text","text":"vale"}]'),
  ('40000000-0000-0000-0000-000000000004', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent', null, '20000000-0000-0000-0000-000000000001', 'Caja',
   '[{"type":"navegador","handoffId":"x","personId":"00000000-0000-0000-0000-00000000000b","personName":"Bea"},{"type":"action","actionId":"y","decidedBy":"Bea"}]');
insert into public.guides (id, org_id, thread_id, message_id, agent_id, app, goal, why, landing, status, completed_by) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000001', 'Holded', 'x', 'x', '{}', 'done', '00000000-0000-0000-0000-00000000000b');
insert into public.account_asks (id, org_id, thread_id, message_id, agent_id, name, need, status, done_by, done_at) values
  ('60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000001', 'Gmail', 'unsupported', 'done', '00000000-0000-0000-0000-00000000000b', now()),
  ('60000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000001', 'Drive', 'unsupported', 'done', '00000000-0000-0000-0000-00000000000a', now());
update public.messages set parts = parts || '[{"type":"guide","guideId":"50000000-0000-0000-0000-000000000001","doneBy":"Bea","decidedBy":"Bea"},
  {"type":"account_ask","askId":"60000000-0000-0000-0000-000000000001","doneBy":"Bea"},{"type":"account_ask","askId":"60000000-0000-0000-0000-000000000002","doneBy":"Ana"}]'
  where id = '40000000-0000-0000-0000-000000000004';
insert into public.decisions (org_id, record_id, source_path, area, kind, question, context, proposed_by, created_on, agent_id, answer, answered_at, answered_by, answered_by_name) values
  ('10000000-0000-0000-0000-000000000001', 'd-1', 'por-decidir/d-1.md', 'finanzas', 'decision', '¿?', 'x', 'caja', '2026-12-01', '20000000-0000-0000-0000-000000000001', 'ok', now(), '00000000-0000-0000-0000-00000000000b', 'Bea');
insert into public.connections (id, org_id, kind, provider, method, hint, connected_by, connected_by_name) values
  ('70000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'account', 'google', 'oauth', 'bea@example.com', '00000000-0000-0000-0000-00000000000b', 'Bea');
insert into public.product_events (org_id, actor, name, attrs)
  select '10000000-0000-0000-0000-000000000001', public.usage_actor(u::uuid), e.name, e.attrs
  from unnest(array['00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b']) u,
       (values ('app_opened', '{}'::jsonb)) e(name, attrs);
insert into auth.audit_log_entries (instance_id, id, payload, ip_address) values
  (null, gen_random_uuid(), '{"actor_id":"00000000-0000-0000-0000-00000000000b","actor_username":"bea@example.com","action":"login"}', ''),
  (null, gen_random_uuid(), '{"actor_id":"00000000-0000-0000-0000-000000000000","traits":{"user_email":"Bea@Example.com"},"action":"user_invited"}', ''),
  (null, gen_random_uuid(), '{"actor_id":"00000000-0000-0000-0000-00000000000a","actor_username":"ana@example.com","action":"login"}', '');

create function pg_temp.act_as(who text, minutes integer default 1, amr boolean default true, how text default 'otp') returns void language sql as $$
  select set_config('request.jwt.claims', (jsonb_build_object('sub', '00000000-0000-0000-0000-00000000000' || who, 'role', 'authenticated')
    || case when amr then jsonb_build_object('amr', jsonb_build_array(jsonb_build_object('method', how, 'timestamp', extract(epoch from now() - make_interval(mins => minutes))::bigint))) else '{}' end)::text, true);
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- Asking for it ------------------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('b', 11);
select throws_ok($$ select public.delete_my_account() $$, '42501', 'sign in again first', 'not with a session signed in a while ago');
select pg_temp.act_as('b', 1, false);
select throws_ok($$ select public.delete_my_account() $$, '42501', 'sign in again first', 'nor one that doesn''t say when');
select pg_temp.act_as('b', 1, true, 'password');
select throws_ok($$ select public.delete_my_account() $$, '42501', 'sign in again first', 'nor with a password');
select pg_temp.act_as('b', 1, true, 'oauth_provider/authorization_code');
select throws_ok($$ select public.delete_my_account() $$, '42501', 'sign in again first', 'nor a tool they have just let in');
select pg_temp.act_as('b');
select set_config('request.jwt.claims', (current_setting('request.jwt.claims')::jsonb || '{"client_id":"x"}')::text, true) \g /dev/null
select throws_ok($$ select public.delete_my_account() $$, '42501', 'sign in again first', '... however it says it signed in');
select pg_temp.act_as('b', 1, true, 'oauth');
select throws_ok($$ select public.delete_my_account() $$, '55000', null, 'Google or Apple is a sign-in');
select set_config('request.jwt.claims', '{"role": "authenticated"}', true) \g /dev/null
select throws_ok($$ select public.delete_my_account() $$, '42501', null, 'nor nobody');
select pg_temp.act_as('b');
select throws_ok($$ select public.delete_my_account() $$, '55000', 'the only owner of a space with others in it', 'nor the only owner of a space with others');
select is(public.my_account_closing(), null, 'nothing happened to the account');
reset role;
select is((select count(*) from public.memberships where user_id = '00000000-0000-0000-0000-00000000000b'), 3::bigint, '... nor to where they are');
create function pg_temp.held() returns text language plpgsql as $$
declare d text;
begin
  perform public.start_account_closing('00000000-0000-0000-0000-00000000000b', now());
  return 'no';
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  return d;
end;
$$;
select is(pg_temp.held(), '["Taller"]', 'it says which');

update public.memberships set role = 'owner' where org_id = '10000000-0000-0000-0000-000000000003' and user_id = '00000000-0000-0000-0000-00000000000c';
set local role authenticated;
select pg_temp.act_as('b');
select throws_ok($$ select public.start_account_closing('00000000-0000-0000-0000-00000000000a', now()) $$, '42501', null, 'nobody closes another''s');
select throws_ok($$ select public.finish_account_closing('00000000-0000-0000-0000-00000000000a') $$, '42501', null, '... nor deletes it');
select throws_ok($$ select public.begin_account_closing() $$, '42501', null, '... nor starts the deletion');
select throws_ok($$ select public.close_account_again_after_restore('00000000-0000-0000-0000-00000000000a', now() - interval '40 days') $$, '42501', null, '... nor by the door for backups');
select is(public.delete_my_account(), now() + interval '30 days', 'handed over, it closes in 30 days');
select is(public.my_account_closing(), now() + interval '30 days', 'and they see the day');
select throws_ok($$ select public.delete_my_account() $$, '55000', null, 'once');
select is((select count(*) from public.organizations), 0::bigint, 'they are in nothing');
select results_eq($$ select name from public.my_closing_organizations() $$, $$ values ('Sola'::text) $$, 'what they were alone in closes too');
select throws_ok($$ select public.create_organization('Nueva', null, null, null) $$, '55000', null, 'they make nothing');
select throws_ok($$ select public.create_personal_space() $$, '55000', null, '... nor a personal space');
select throws_ok($$ select public.reopen_organization('10000000-0000-0000-0000-000000000002') $$, '55000', null, '... nor bring a space back alone');
reset role;
select throws_ok($$ insert into public.memberships (org_id, user_id, role, display_name) values ('10000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea') $$, '55000', null, '... nor join');
select is((select reports_to from public.agents where id = '20000000-0000-0000-0000-000000000001'), '00000000-0000-0000-0000-00000000000a'::uuid, 'their agents answer to another owner');
select results_eq($$ select connection_id, left_by from public.connection_exits $$, $$ values ('70000000-0000-0000-0000-000000000001'::uuid, '00000000-0000-0000-0000-00000000000b'::uuid) $$, 'and their accounts are disconnected');
select is((select author_name from public.messages where id = '40000000-0000-0000-0000-000000000001'), 'Bea', 'their name stays for now');

-- Brought back -------------------------------------------------------------------------------------------------------
select is(public.begin_account_closing(), null, 'not deleted before its day');
select throws_ok($$ select public.finish_account_closing('00000000-0000-0000-0000-00000000000b') $$, '55000', null, '... not even asked for');
select throws_ok($$ select public.finish_account_closing('00000000-0000-0000-0000-00000000000a') $$, '55000', null, '... nor one nobody closed');
set local role authenticated;
select lives_ok($$ select public.keep_my_account() $$, 'they bring it back');
select is(public.my_account_closing(), null, 'and it is no longer going');
select results_eq($$ select name from public.organizations $$, $$ values ('Sola'::text) $$, 'with what they were alone in, and only that');
select throws_ok($$ select public.keep_my_account() $$, '55000', null, 'once');

-- After a backup is restored -----------------------------------------------------------------------------------------
reset role;
select ok(public.close_account_again_after_restore('00000000-0000-0000-0000-00000000000b', now() - interval '31 days'), 'closed in the backup, its day already past');
select throws_ok($$ select public.close_account_again_after_restore('00000000-0000-0000-0000-00000000000a', now()) $$, '22023', null, 'one whose 30 days hadn''t passed is not closed by this door');
select is(public.delay_account_closings_after_restore(array['00000000-0000-0000-0000-00000000000b'::uuid]), 0, 'one with a slip goes on');
select is(public.delay_account_closings_after_restore('{}'), 1, 'one without waits its 30 days again');
set local role authenticated;
select public.keep_my_account() \g /dev/null

-- Its day ------------------------------------------------------------------------------------------------------------
select public.delete_my_account() \g /dev/null
reset role;
update public.account_closings set closes_on = now();
insert into storage.objects (bucket_id, name) values ('avatars', '00000000-0000-0000-0000-00000000000b/x.jpg'), ('avatars', '00000000-0000-0000-0000-00000000000a/x.jpg');
select is(public.begin_account_closing(), '00000000-0000-0000-0000-00000000000b'::uuid, 'on its day it begins');
select is(public.begin_account_closing(), null, 'one being deleted is nobody else''s');
update public.account_closings set leased_until = now();
select is(public.begin_account_closing(), '00000000-0000-0000-0000-00000000000b'::uuid, 'and is taken up again once let go');
select is(public.delay_account_closings_after_restore('{}'), 0, 'one that began is not delayed');
set local role authenticated;
select throws_ok($$ select public.keep_my_account() $$, '55000', null, 'and it no longer comes back');
reset role;
select results_eq($$ select * from public.account_photos('00000000-0000-0000-0000-00000000000b') $$, $$ values ('00000000-0000-0000-0000-00000000000b/x.jpg'::text) $$, 'its photo, and no one else''s');
select throws_ok($$ select public.finish_account_closing('00000000-0000-0000-0000-00000000000b') $$, '55000', null, 'its row waits for its photo');
set local storage.allow_delete_query = 'true';
delete from storage.objects where name like '00000000-0000-0000-0000-00000000000b/%';
select lives_ok($$ select public.finish_account_closing('00000000-0000-0000-0000-00000000000b') $$, 'then it goes');

select results_eq($$ select id from auth.users where id::text like '00000000-0000-0000-0000-00000000000_' order by 1 $$,
  $$ values ('00000000-0000-0000-0000-00000000000a'::uuid), ('00000000-0000-0000-0000-00000000000c') $$, 'only that person');
select is((select count(*) from public.account_closings), 0::bigint, 'with its closing');
select results_eq($$ select author_name from public.messages where thread_id = '30000000-0000-0000-0000-000000000001' order by id $$,
  $$ values ('Antiguo miembro'::text), ('Ana'), ('Carlos'), ('Caja') $$, 'their messages stay, without the name');
select is((select parts->0->>'authorName' from public.messages where id = '40000000-0000-0000-0000-000000000002'), 'Antiguo miembro', 'nor where one is quoted');
select is((select parts->1->>'text' from public.messages where id = '40000000-0000-0000-0000-000000000002'), 'vale', '... whose own words stay');
select is((select parts->0->>'authorName' from public.messages where id = '40000000-0000-0000-0000-000000000003'), 'Ana', '... and another''s quote is as it was');
select is((select parts->0->>'personName' || ', ' || (parts->1->>'decidedBy') from public.messages where id = '40000000-0000-0000-0000-000000000004'), 'Antiguo miembro, Bea', 'nor on a browser''s card; what they approved keeps it');
select is((select concat_ws(', ', parts->2->>'doneBy', parts->2->>'decidedBy', parts->3->>'doneBy', parts->4->>'doneBy') from public.messages where id = '40000000-0000-0000-0000-000000000004'),
  'Antiguo miembro, Bea, Antiguo miembro, Ana', 'nor on what they finished for an agent; what they decided there keeps it, and another''s stays');
select is((select answered_by_name from public.decisions where record_id = 'd-1'), 'Bea', 'what they decided keeps their name');
select results_eq($$ select email, invited_by_name from public.invitations $$, $$ values ('nueva@example.com'::text, 'Antiguo miembro'::text) $$, 'no invitation keeps their address');
select is((select count(*) from auth.audit_log_entries where payload::text ilike '%bea@example.com%'), 0::bigint, 'nor does the sign-in log');
select is((select count(*) from auth.audit_log_entries where payload::text ilike '%ana@example.com%'), 1::bigint, '... and another''s stays');
select results_eq($$ select actor from public.product_events $$, $$ values (public.usage_actor('00000000-0000-0000-0000-00000000000a')) $$, 'nor their visits');
select isnt((select closes_on from public.organizations where id = '10000000-0000-0000-0000-000000000002'), null, 'the space they were alone in is still to be deleted');

-- A personal space where others stayed, and a space already closing --------------------------------------------------
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000e', 'eva@example.com');
insert into public.organizations (id, slug, name, created_by, kind) values
  ('10000000-0000-0000-0000-000000000005', 'personal-e', 'Personal', '00000000-0000-0000-0000-00000000000e', 'personal'),
  ('10000000-0000-0000-0000-000000000006', 'cierra', 'Cierra', '00000000-0000-0000-0000-00000000000a', 'company');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-00000000000e', 'owner', 'Eva'),
  ('10000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-00000000000e', 'owner', 'Eva'),
  ('10000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana');
insert into health.sources (id, org_id, provider, external_user_id, consented_at, consent_version)
  select 'a0000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000005', 'whoop', 'w', now(), '1';
insert into public.connections (id, org_id, kind, provider, method, hint, connected_by, connected_by_name) values
  ('70000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000006', 'account', 'google', 'oauth', 'eva@example.com', '00000000-0000-0000-0000-00000000000e', 'Eva');
set local role authenticated;
select pg_temp.act_as('a');
select public.close_organization('10000000-0000-0000-0000-000000000006', 'Cierra') \g /dev/null
select pg_temp.act_as('e');
select public.delete_my_account() \g /dev/null
select public.keep_my_account() \g /dev/null
select results_eq($$ select id from public.organizations $$, $$ values ('10000000-0000-0000-0000-000000000005'::uuid) $$, 'their own personal space is theirs again');
select public.delete_my_account() \g /dev/null
select pg_temp.act_as('a');
select lives_ok($$ select public.reopen_organization('10000000-0000-0000-0000-000000000006') $$, 'another owner brings back what was closing');
reset role;
select is((select count(*) from public.memberships where user_id = '00000000-0000-0000-0000-00000000000e'), 0::bigint, '... without them');
select is((select left_by from public.connection_exits where connection_id = '70000000-0000-0000-0000-000000000002'), '00000000-0000-0000-0000-00000000000e'::uuid, '... and their account leaves it');
update public.account_closings set closes_on = now();
select public.begin_account_closing() \g /dev/null
select public.finish_account_closing('00000000-0000-0000-0000-00000000000e') \g /dev/null
select is((select count(*) from health.sources where org_id = '10000000-0000-0000-0000-000000000005'), 0::bigint, 'what they measured of themselves goes from the space that stays');
select is((select count(*) from public.organizations where id = '10000000-0000-0000-0000-000000000005'), 1::bigint, '... which stays');

-- Their personal space, closed by its other owner --------------------------------------------------------------------
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000001', 'uno@example.com'), ('00000000-0000-0000-0000-000000000002', 'dos@example.com');
insert into public.organizations (id, slug, name, created_by, kind) values
  ('10000000-0000-0000-0000-000000000011', 'personal-1', 'Personal', '00000000-0000-0000-0000-000000000001', 'personal'),
  ('10000000-0000-0000-0000-000000000012', 'personal-2', 'Personal', '00000000-0000-0000-0000-000000000002', 'personal');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000001', 'owner', 'Uno'),
  ('10000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000002', 'owner', 'Dos'),
  ('10000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana');
insert into health.sources (id, org_id, provider, external_user_id, consented_at, consent_version) values
  ('a0000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000012', 'whoop', 'w2', now(), '1');
create function pg_temp.mine() returns setof text language sql as $$
  select x.org_id::text || ' ' || x.role from public.memberships x where x.user_id = auth.uid() $$;
set local role authenticated;
select pg_temp.act_as('1');
select public.delete_my_account() \g /dev/null
select pg_temp.act_as('a');
select public.close_organization('10000000-0000-0000-0000-000000000011', 'Personal') \g /dev/null
select pg_temp.act_as('1');
select is(public.keep_my_account(), '{}'::text[], 'closed after they left it: the account comes back');
select results_eq($$ select id from public.my_closing_organizations() $$, $$ values ('10000000-0000-0000-0000-000000000011'::uuid) $$, '... and the space is theirs to bring back');
select pg_temp.act_as('a');
select public.reopen_organization('10000000-0000-0000-0000-000000000011') \g /dev/null
select pg_temp.act_as('1');
select results_eq($$ select * from pg_temp.mine() $$, $$ values ('10000000-0000-0000-0000-000000000011 owner'::text) $$, 'whoever does, they own it again');
select pg_temp.act_as('a');
select public.close_organization('10000000-0000-0000-0000-000000000012', 'Personal') \g /dev/null
select pg_temp.act_as('2');
select public.delete_my_account() \g /dev/null
select is(public.keep_my_account(), '{}'::text[], 'closed before they asked: the same');
select results_eq($$ select id from public.my_closing_organizations() $$, $$ values ('10000000-0000-0000-0000-000000000012'::uuid) $$, '... and the space too');
select public.delete_my_account() \g /dev/null
select pg_temp.act_as('a');
select public.reopen_organization('10000000-0000-0000-0000-000000000012') \g /dev/null
reset role;
update public.account_closings set closes_on = now() where user_id = '00000000-0000-0000-0000-000000000002';
select is(public.begin_account_closing(), '00000000-0000-0000-0000-000000000002'::uuid, 'not kept, its day comes');
select public.finish_account_closing('00000000-0000-0000-0000-000000000002') \g /dev/null
select is((select count(*) from health.sources where org_id = '10000000-0000-0000-0000-000000000012'), 0::bigint, 'and what they measured of themselves goes from the space its other owner brought back');

-- Kept once one of their spaces has begun to be deleted, and with one they were in as a member, with no owner -------
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000003', 'tres@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000013', 'empezada', 'Empezada'), ('10000000-0000-0000-0000-000000000014', 'sin-nadie', 'Sin nadie');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000013', '00000000-0000-0000-0000-000000000003', 'owner', 'Tres'),
  ('10000000-0000-0000-0000-000000000014', '00000000-0000-0000-0000-000000000003', 'member', 'Tres');
set local role authenticated;
select pg_temp.act_as('3');
select public.delete_my_account() \g /dev/null
reset role;
insert into public.organisation_closings (org_id, closed_at) values ('10000000-0000-0000-0000-000000000013', now());
set local role authenticated;
select is(public.keep_my_account(), array['Empezada'], 'the account comes back, saying which space does not');
select is(public.my_account_closing(), null, '... and is no longer going');
select results_eq($$ select * from pg_temp.mine() $$, $$ values ('10000000-0000-0000-0000-000000000014 member'::text) $$, '... with the other, as it was');
reset role;
select isnt((select closes_on from public.organizations where id = '10000000-0000-0000-0000-000000000013'), null, '... and the one being deleted goes on closing');
select ok(not has_function_privilege('authenticated', 'public.put_back(uuid)', 'execute'), 'nobody puts a space back by the inner door');
select ok(not has_function_privilege('authenticated', 'public.start_account_closing(uuid, timestamptz)', 'execute'), 'nor closes another''s account');

-- Both owners of a personal space deleting their accounts -------------------------------------------------------------
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000004', 'cuatro@example.com'), ('00000000-0000-0000-0000-000000000005', 'cinco@example.com');
insert into public.organizations (id, slug, name, created_by, kind) values ('10000000-0000-0000-0000-000000000015', 'personal-4', 'Personal', '00000000-0000-0000-0000-000000000004', 'personal');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000015', '00000000-0000-0000-0000-000000000004', 'owner', 'Cuatro'),
  ('10000000-0000-0000-0000-000000000015', '00000000-0000-0000-0000-000000000005', 'owner', 'Cinco');
insert into public.connections (id, org_id, kind, provider, method, hint, connected_by, connected_by_name) values
  ('70000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000015', 'account', 'google', 'oauth', 'cinco@example.com', '00000000-0000-0000-0000-000000000005', 'Cinco');
set local role authenticated;
select pg_temp.act_as('4');
select public.delete_my_account() \g /dev/null
select pg_temp.act_as('5');
select public.delete_my_account() \g /dev/null
select throws_ok($$ select public.reopen_organization('10000000-0000-0000-0000-000000000015') $$, '55000', null, 'whoever is deleting their account opens nothing');
select pg_temp.act_as('4');
select is(public.keep_my_account(), '{}'::text[], 'one of the two stays');
select lives_ok($$ select public.reopen_organization('10000000-0000-0000-0000-000000000015') $$, '... and brings their space back, though the other is still going');
select results_eq($$ select * from pg_temp.mine() $$, $$ values ('10000000-0000-0000-0000-000000000015 owner'::text) $$, '... as its owner');
reset role;
select is((select count(*) from public.memberships where org_id = '10000000-0000-0000-0000-000000000015'), 1::bigint, '... without the other');
select is((select left_by from public.connection_exits where connection_id = '70000000-0000-0000-0000-000000000003'), '00000000-0000-0000-0000-000000000005'::uuid, '... whose account leaves it');
set local role authenticated;
select pg_temp.act_as('4');
select public.close_organization('10000000-0000-0000-0000-000000000015', 'Personal') \g /dev/null
select pg_temp.act_as('5');
select public.keep_my_account() \g /dev/null
reset role;
select isnt((select closes_on from public.organizations where id = '10000000-0000-0000-0000-000000000015'), null, 'closed again since, the other''s return doesn''t open it');

-- Kept when one of their spaces is already gone, and asked for while an owner was closing one they are in -----------
delete from public.organizations where id = '10000000-0000-0000-0000-000000000014';
insert into public.organizations (id, slug, name) values ('10000000-0000-0000-0000-000000000016', 'ida', 'Ida');
insert into public.memberships (org_id, user_id, role, display_name) values ('10000000-0000-0000-0000-000000000016', '00000000-0000-0000-0000-000000000005', 'owner', 'Cinco');
set local role authenticated;
select pg_temp.act_as('5');
select public.delete_my_account() \g /dev/null
reset role;
delete from public.organizations where id = '10000000-0000-0000-0000-000000000016';
set local role authenticated;
select is(public.keep_my_account(), array[null]::text[], 'a space already gone is told, without its name');
reset role;
select matches(pg_get_functiondef('public.start_account_closing(uuid, timestamptz)'::regprocedure), 'continue when not exists', 'a space closed while it waited is not one they were alone in');

-- What someone had in a closing space, once it opens without them ------------------------------------------------------
-- Seis and Siete own it, Ocho is a member. Ocho asks while it closes; Siete before, when both own it still.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000006', 'seis@example.com'), ('00000000-0000-0000-0000-000000000007', 'siete@example.com'), ('00000000-0000-0000-0000-000000000008', 'ocho@example.com');
insert into public.organizations (id, slug, name) values ('10000000-0000-0000-0000-000000000017', 'obra', 'Obra'), ('10000000-0000-0000-0000-000000000018', 'otra-mas', 'Otra más');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000017', '00000000-0000-0000-0000-000000000006', 'owner', 'Seis'),
  ('10000000-0000-0000-0000-000000000017', '00000000-0000-0000-0000-000000000007', 'owner', 'Siete'),
  ('10000000-0000-0000-0000-000000000017', '00000000-0000-0000-0000-000000000008', 'member', 'Ocho'),
  ('10000000-0000-0000-0000-000000000018', '00000000-0000-0000-0000-000000000007', 'owner', 'Siete');
insert into public.agents (id, org_id, name, ghost, department, reports_to) values
  ('20000000-0000-0000-0000-000000000017', '10000000-0000-0000-0000-000000000017', 'Peón', 'base', 'finanzas', '00000000-0000-0000-0000-000000000008'),
  ('20000000-0000-0000-0000-000000000018', '10000000-0000-0000-0000-000000000017', 'Capataz', 'base', 'direccion', '00000000-0000-0000-0000-000000000007');
insert into public.agent_routines (org_id, agent_id, created_by, title, instruction, kind, hour) values
  ('10000000-0000-0000-0000-000000000017', '20000000-0000-0000-0000-000000000017', '00000000-0000-0000-0000-000000000007', 'La de Siete', 'x', 'days', 9),
  ('10000000-0000-0000-0000-000000000017', '20000000-0000-0000-0000-000000000017', '00000000-0000-0000-0000-000000000008', 'La de Ocho', 'x', 'days', 9);
insert into public.threads (id, org_id, agent_id, title) values ('30000000-0000-0000-0000-000000000017', '10000000-0000-0000-0000-000000000017', '20000000-0000-0000-0000-000000000017', 'x');
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts) values
  ('40000000-0000-0000-0000-000000000017', '30000000-0000-0000-0000-000000000017', '10000000-0000-0000-0000-000000000017', 'agent', '20000000-0000-0000-0000-000000000017', 'Peón', '[{"type":"text","text":"x"}]');
insert into public.agent_actions (org_id, thread_id, message_id, agent_id, tool, input, label, requested_by, decider) values
  ('10000000-0000-0000-0000-000000000017', '30000000-0000-0000-0000-000000000017', '40000000-0000-0000-0000-000000000017', '20000000-0000-0000-0000-000000000017', 'x', '{}', 'x', '00000000-0000-0000-0000-000000000008', 'requester');
insert into public.agent_access (org_id, agent_id, user_id, level) values ('10000000-0000-0000-0000-000000000017', '20000000-0000-0000-0000-000000000017', '00000000-0000-0000-0000-000000000008', 'talk')
  on conflict (agent_id, user_id) do update set level = 'talk';
insert into public.invitations (org_id, email, role, invited_by, invited_by_name) values ('10000000-0000-0000-0000-000000000017', 'ocho@example.com', 'member', '00000000-0000-0000-0000-000000000006', 'Seis');
insert into public.connections (id, org_id, kind, provider, method, hint, connected_by, connected_by_name) values
  ('70000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000017', 'account', 'google', 'oauth', 'ocho@example.com', '00000000-0000-0000-0000-000000000008', 'Ocho'),
  ('70000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000017', 'account', 'github', 'oauth', 'seis@example.com', '00000000-0000-0000-0000-000000000006', 'Seis');
set local role authenticated;
select pg_temp.act_as('6');
select public.close_organization('10000000-0000-0000-0000-000000000017', 'Obra') \g /dev/null
select pg_temp.act_as('8');
select public.delete_my_account() \g /dev/null
select pg_temp.act_as('7');
select public.close_organization('10000000-0000-0000-0000-000000000018', 'Otra más') \g /dev/null
reset role;
-- As an account being deleted whose place in the space was left: put_back takes it out.
insert into public.account_closings (user_id, closed_at, closes_on) values ('00000000-0000-0000-0000-000000000007', now(), now() + interval '30 days');
select results_eq($$ select user_id from public.closing_members where org_id = '10000000-0000-0000-0000-000000000017' order by 1 $$,
  $$ values ('00000000-0000-0000-0000-000000000006'::uuid), ('00000000-0000-0000-0000-000000000007') $$, 'the member who deletes their account is out of the closing space');
set local role authenticated;
select pg_temp.act_as('6');
select public.reopen_organization('10000000-0000-0000-0000-000000000017') \g /dev/null
reset role;
select results_eq($$ select user_id from public.memberships where org_id = '10000000-0000-0000-0000-000000000017' $$, $$ values ('00000000-0000-0000-0000-000000000006'::uuid) $$, 'it opens with who stays');
select results_eq($$ select name, reports_to from public.agents where org_id = '10000000-0000-0000-0000-000000000017' order by 1 $$,
  $$ values ('Capataz'::text, '00000000-0000-0000-0000-000000000006'::uuid), ('Peón', '00000000-0000-0000-0000-000000000006') $$, 'the agents of the two who left answer to the owner who opens it');
select results_eq($$ select created_by from public.agent_routines where org_id = '10000000-0000-0000-0000-000000000017' $$,
  $$ values ('00000000-0000-0000-0000-000000000006'::uuid), ('00000000-0000-0000-0000-000000000006') $$, '... their routines go on as that owner''s');
select is((select decider from public.agent_actions where org_id = '10000000-0000-0000-0000-000000000017'), 'owner', '... and what only one of them could approve, an owner can');
select is((select count(*) from public.agent_access where org_id = '10000000-0000-0000-0000-000000000017' and user_id = '00000000-0000-0000-0000-000000000008'), 0::bigint, 'what the member could open is not kept for when they are invited again');
select is((select count(*) from public.invitations where email = 'ocho@example.com'), 0::bigint, '... nor an invitation from before');
select is((select left_by from public.connection_exits where connection_id = '70000000-0000-0000-0000-000000000004'), '00000000-0000-0000-0000-000000000008'::uuid, 'their account leaves');
select is((select count(*) from public.connection_exits where connection_id = '70000000-0000-0000-0000-000000000005'), 0::bigint, '... and the owner''s stays');
select is((select count(*) from public.closing_members where org_id = '10000000-0000-0000-0000-000000000018'), 1::bigint, 'opening one takes nobody out of another');

-- One session can't show two at once, so these hold the pair of locks by their words: joining waits for a closing under
-- way, and a member leaving, who hands their agents to this person, doesn't cross with it (a deadlock with `for update`).
select matches(pg_get_functiondef('public.start_account_closing(uuid, timestamptz)'::regprocedure), 'u\.id = person for no key update;', 'closing holds the person''s row, not those that point at it');
select matches(pg_get_functiondef('public.start_account_closing(uuid, timestamptz)'::regprocedure), 'pg_advisory_xact_lock\([^;]*;\s*if exists \(select 1 from public\.closing_members', 'of two owners of a closing space who go at once, the second looks once the first is out');
select matches(pg_get_functiondef('public.refuse_account_closing()'::regprocedure), 'u\.id = new\.user_id for share;', 'and joining waits for it');

-- The one list of names ----------------------------------------------------------------------------------------------
select is(
  array(select k.tbl || '.' || k.name from public.names_kept() k
        where not exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = k.tbl and c.column_name = k.name)
           or not exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = k.tbl and c.column_name = k.who and c.data_type = 'uuid')),
  '{}'::text[], 'every line of it is a real column');
select is(
  array(select c.table_name || '.' || c.column_name from information_schema.columns c
        join information_schema.tables t using (table_schema, table_name)
        where c.table_schema = 'public' and t.table_type = 'BASE TABLE' and c.column_name like '%\_by\_name'
          and not exists (select 1 from public.names_kept() k where k.tbl = c.table_name and k.name = c.column_name) order by 1),
  -- Written from the record, with no person's id beside it: the record keeps its own history (decision 3).
  array['external_parties.proposed_by_name'], 'and every column that signs with a name is in it');
select is(
  array(select x.conrelid::regclass::text from pg_constraint x where x.contype = 'f' and x.confrelid = 'auth.users'::regclass
        and x.confdeltype = 'c' and x.conrelid::regclass::text ~ 'answers?$'),
  '{}'::text[], 'nobody''s answers go with them');

select * from finish();
rollback;
