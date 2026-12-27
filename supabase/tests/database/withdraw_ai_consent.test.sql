-- Taking back the permission for the AI (20261227100000_withdraw_ai_consent.sql): only the person's own, nothing of
-- theirs gets in afterwards from any device, and the spaces where nobody else is left stop
-- (20261227200000_spaces_without_ai_consent.sql).
begin;
select plan(43);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'dani@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'de-ana', 'De Ana'),
  ('10000000-0000-0000-0000-000000000003', 'de-dani', 'De Dani');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'owner', 'Bea'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000d', 'owner', 'Dani');
insert into public.agents (id, org_id, name, ghost, department, member_default)
  select ('20000000-0000-0000-0000-00000000000' || i)::uuid, ('10000000-0000-0000-0000-00000000000' || i)::uuid, 'Caja', 'base', 'finanzas', 'talk' from generate_series(1, 3) i;
insert into public.threads (id, org_id, agent_id, title)
  select ('30000000-0000-0000-0000-00000000000' || i)::uuid, ('10000000-0000-0000-0000-00000000000' || i)::uuid, ('20000000-0000-0000-0000-00000000000' || i)::uuid, 'x' from generate_series(1, 3) i;
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, state, parts)
  select ('40000000-0000-0000-0000-00000000000' || i)::uuid, ('30000000-0000-0000-0000-00000000000' || i)::uuid, ('10000000-0000-0000-0000-00000000000' || i)::uuid, 'agent',
    ('20000000-0000-0000-0000-00000000000' || i)::uuid, 'Caja', 'working', '[]' from generate_series(1, 3) i;
insert into public.agent_runs (id, org_id, agent_id, state, origin)
  select ('70000000-0000-0000-0000-00000000000' || i)::uuid, ('10000000-0000-0000-0000-00000000000' || i)::uuid, ('20000000-0000-0000-0000-00000000000' || i)::uuid, 'running', 'schedule' from generate_series(1, 3) i;
insert into public.channel_links (user_id, channel, external_id) values
  ('00000000-0000-0000-0000-00000000000a', 'whatsapp', '+34600000001'),
  ('00000000-0000-0000-0000-00000000000a', 'instagram', '111'),
  ('00000000-0000-0000-0000-00000000000b', 'whatsapp', '+34600000002');
insert into public.channel_link_codes (code, user_id, channel, expires_at) values ('ABCDEF', '00000000-0000-0000-0000-00000000000a', 'whatsapp', now() + interval '10 minutes');
insert into public.programs (id, org_id, agent_id, key, name) values ('80000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'la mesa', 'La Mesa');
insert into public.episodes (id, org_id, program_id, agent_id, number, title, published_on, summary, audios) values
  ('81000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '80000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 1, 'x', '2026-12-01', 'x',
   '[{"lang":"es","path":"10000000-0000-0000-0000-000000000001/30000000-0000-0000-0000-000000000001/es.mp3","mediaType":"audio/mpeg"}]');
-- Ana's comment and Bea's, each waiting for the agent's answer.
insert into public.episode_comments (id, org_id, episode_id, author_kind, author_user, author_name, body) values
  ('82000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', '81000000-0000-0000-0000-000000000001', 'person', '00000000-0000-0000-0000-00000000000a', 'Ana', '@Caja ¿y esto?'),
  ('82000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', '81000000-0000-0000-0000-000000000001', 'person', '00000000-0000-0000-0000-00000000000b', 'Bea', '@Caja ¿y esto?');
insert into public.episode_comments (id, org_id, episode_id, author_kind, author_agent, author_name, parent_id, answers, state) values
  ('83000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', '81000000-0000-0000-0000-000000000001', 'agent', '20000000-0000-0000-0000-000000000001', 'Caja', '82000000-0000-0000-0000-00000000000a', '82000000-0000-0000-0000-00000000000a', 'working'),
  ('83000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', '81000000-0000-0000-0000-000000000001', 'agent', '20000000-0000-0000-0000-000000000001', 'Caja', '82000000-0000-0000-0000-00000000000b', '82000000-0000-0000-0000-00000000000b', 'working');

create function pg_temp.act_as(who text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000000' || who, 'role', 'authenticated')::text, true);
$$;
grant execute on all functions in schema pg_temp to authenticated;
create function pg_temp.stopped() returns text language sql as $$
  select coalesce(string_agg(slug, ',' order by slug), '') from public.organizations where ai_off_since is not null and not agents_may_work;
$$;

-- Who ----------------------------------------------------------------------------------------------------------------
set local role anon;
select throws_ok($$ select public.withdraw_ai_consent() $$, '42501', 'permission denied for function withdraw_ai_consent', 'nobody signed out takes it back');
reset role;
set local role authenticated;
select pg_temp.act_as('a');
select lives_ok($$ select public.agree_to_ai(1) $$, 'Ana agrees');
select pg_temp.act_as('b');
select lives_ok($$ select public.agree_to_ai(1) $$, '... and Bea');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated", "client_id": "herramienta"}', true);
select throws_ok($$ select public.withdraw_ai_consent() $$, '42501', null, 'a tool signed in as Ana doesn''t take it back for her');
select pg_temp.act_as('a');
select throws_ok($$ update public.ai_consents set version = 0 $$, '42501', null, 'nor is the row written by hand');
select throws_ok($$ select public.took_back_ai_consent('00000000-0000-0000-0000-00000000000b') $$, '42501', null, 'nobody asks whether somebody else did');
select throws_ok($$ select public.follow_ai_consents('10000000-0000-0000-0000-000000000003') $$, '42501', null, '... nor stops a space by the inner door');
reset role;
update public.ai_consents set agreed_at = '2026-12-01';
set local role authenticated;
select lives_ok($$ select public.withdraw_ai_consent() $$, 'Ana takes it back');
select results_eq($$ select version, agreed_at::date, withdrawn_at from public.ai_consents $$, $$ values (0, '2026-12-01'::date, now()) $$, '... and both days are kept');
reset role;
select results_eq($$ select version, withdrawn_at from public.ai_consents where user_id = '00000000-0000-0000-0000-00000000000b' $$, $$ values (1, null::timestamptz) $$, 'Bea''s is as it was');

-- What stops for her ---------------------------------------------------------------------------------------------------
select results_eq($$ select user_id, channel from public.channel_links $$, $$ values ('00000000-0000-0000-0000-00000000000b'::uuid, 'whatsapp') $$, 'her WhatsApp and Instagram are unlinked, Bea''s isn''t');
select is_empty($$ select * from public.channel_link_codes $$, '... and a code she had asked for links nothing');
select results_eq($$ select id, state from public.episode_comments where author_kind = 'agent' order by id $$,
  $$ values ('83000000-0000-0000-0000-00000000000a'::uuid, 'failed'), ('83000000-0000-0000-0000-00000000000b', 'working') $$, 'her comment not yet passed on never is; Bea''s waits');
set local role authenticated;
select throws_ok($$ select public.send_message(gen_random_uuid(), 'hola', '30000000-0000-0000-0000-000000000001') $$, '42501', 'they took back their permission for the AI', 'another device of hers sends nothing');
select throws_ok($$ select public.post_message('30000000-0000-0000-0000-000000000001', 'hola') $$, '42501', 'they took back their permission for the AI', '... nor an older app');
select pg_temp.act_as('b');
select lives_ok($$ select public.send_message(gen_random_uuid(), 'hola', '30000000-0000-0000-0000-000000000001') $$, 'Bea goes on writing');
select pg_temp.act_as('d');
select lives_ok($$ select public.send_message(gen_random_uuid(), 'hola', '30000000-0000-0000-0000-000000000003') $$, 'and so does whoever was never asked');
reset role;
set local role service_role;
select throws_ok($$ insert into public.messages (thread_id, org_id, author_kind, author_user, author_name, parts) values ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'person', '00000000-0000-0000-0000-00000000000a', 'Ana', '[]') $$, '42501', null, 'nor does the engine write as her');
select lives_ok($$ insert into public.messages (thread_id, org_id, author_kind, author_user, author_name, parts, import_key) values ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'person', '00000000-0000-0000-0000-00000000000a', 'Ana', '[]', 'telegram:1:1') $$, 'a chat somebody imports keeps her old words');
reset role;

-- The spaces -----------------------------------------------------------------------------------------------------------
select is(pg_temp.stopped(), 'de-ana', 'the space where she is alone stops, not the one with Bea, nor Dani''s');
select results_eq($$ select org_id, state from public.messages where id::text like '40000000%' order by org_id $$,
  $$ values ('10000000-0000-0000-0000-000000000001'::uuid, 'working'), ('10000000-0000-0000-0000-000000000002', 'done'), ('10000000-0000-0000-0000-000000000003', 'working') $$, 'what was being written there ends');
select results_eq($$ select org_id, state, ending from public.agent_runs order by org_id $$,
  $$ values ('10000000-0000-0000-0000-000000000001'::uuid, 'running', null), ('10000000-0000-0000-0000-000000000002', 'failed', 'ai_consent_withdrawn'), ('10000000-0000-0000-0000-000000000003', 'running', null) $$, '... and what was running');
select ok(public.organisation_open('10000000-0000-0000-0000-000000000001') and not public.organisation_open('10000000-0000-0000-0000-000000000002'), 'the tick takes nothing more of it');

-- Again, it changes nothing.
update public.ai_consents set withdrawn_at = '2026-12-10' where version = 0;
set local role authenticated;
select pg_temp.act_as('a');
select lives_ok($$ select public.withdraw_ai_consent() $$, 'taking it back again');
select results_eq($$ select withdrawn_at::date from public.ai_consents $$, $$ values ('2026-12-10'::date) $$, '... keeps the day she did');

-- The last one of a shared space.
select pg_temp.act_as('b');
select lives_ok($$ select public.withdraw_ai_consent() $$, 'Bea takes it back too');
reset role;
select is(pg_temp.stopped(), 'de-ana,panaderia', '... and with nobody left who agrees, the shared space stops');
insert into public.memberships (org_id, user_id, role, display_name) values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000c', 'member', 'Carla');
select is(pg_temp.stopped(), 'de-ana', 'somebody who joins has it working again');
delete from public.memberships where org_id = '10000000-0000-0000-0000-000000000001' and user_id = '00000000-0000-0000-0000-00000000000c';
select is(pg_temp.stopped(), 'de-ana,panaderia', '... until they leave');

-- Agreeing again.
set local role authenticated;
select pg_temp.act_as('a');
select throws_ok($$ select public.agree_to_ai(0) $$, '23514', null, 'nobody agrees to nothing');
select throws_ok($$ select public.agree_to_ai(null) $$, '23514', null, '... nor to null');
select lives_ok($$ select public.agree_to_ai(1) $$, 'Ana agrees again');
select results_eq($$ select version, agreed_at, withdrawn_at from public.ai_consents $$, $$ values (1, now(), null::timestamptz) $$, '... from today');
select lives_ok($$ select public.send_message(gen_random_uuid(), 'hola', '30000000-0000-0000-0000-000000000002') $$, '... and writes');
reset role;
select is(pg_temp.stopped(), '', 'and her spaces work again, the shared one too');

-- Closing and coming back, with everybody's permission taken back.
set local role authenticated;
select pg_temp.act_as('a');
select lives_ok($$ select public.withdraw_ai_consent() $$, 'Ana takes it back once more');
select lives_ok($$ select public.close_organization('10000000-0000-0000-0000-000000000002', 'De Ana') $$, '... and closes her space');
reset role;
select is((select agents_may_work from public.organizations where slug = 'de-ana'), false, 'closing, it doesn''t work either');
set local role authenticated;
select lives_ok($$ select public.reopen_organization('10000000-0000-0000-0000-000000000002') $$, 'she brings it back');
reset role;
select is(pg_temp.stopped(), 'de-ana,panaderia', '... and it is still stopped');
delete from auth.users where id = '00000000-0000-0000-0000-00000000000a';
select is_empty($$ select * from public.ai_consents where user_id = '00000000-0000-0000-0000-00000000000a' $$, 'it goes with her account');

select throws_ok($$ insert into public.ai_consents (user_id, version) values ('00000000-0000-0000-0000-00000000000c', 0) $$, '23514', null, 'a withdrawal always has its day');
select throws_ok($$ update public.ai_consents set version = 1 where user_id = '00000000-0000-0000-0000-00000000000b' $$, '23514', null, '... and a yes none');

select * from finish();
rollback;
