-- Closing an organisation (20261223671000_close_organisation.sql): who may, what everyone sees while it closes, bringing
-- it back, and that nothing but its own day, by the database's clock, lets it be deleted.
begin;
select plan(51);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carlos@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'dani@example.com');
insert into public.profiles (user_id, full_name) values
  ('00000000-0000-0000-0000-00000000000a', 'Ana'), ('00000000-0000-0000-0000-00000000000d', 'Dani')
on conflict (user_id) do update set full_name = excluded.full_name;
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería Sol'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'owner', 'Bea'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000c', 'member', 'Carlos'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000d', 'owner', 'Dani');
insert into public.agents (id, org_id, name, ghost, department, reports_to) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Caja', 'base', 'finanzas', '00000000-0000-0000-0000-00000000000c'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'Caja', 'base', 'finanzas', '00000000-0000-0000-0000-00000000000d');
insert into public.threads (id, org_id, agent_id, title) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'x'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', 'x');
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, state, parts) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent', '20000000-0000-0000-0000-000000000001', 'Caja', 'working', '[]'),
  ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'agent', '20000000-0000-0000-0000-000000000002', 'Caja', 'working', '[]');
insert into public.decisions (id, org_id, record_id, source_path, area, kind, question, context, proposed_by, created_on, agent_id) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'd-1', 'por-decidir/d-1.md', 'finanzas', 'decision', '¿Compramos?', 'x', 'caja', '2026-12-01', '20000000-0000-0000-0000-000000000001');
insert into public.plan_tasks (id, org_id, record_id, title, state, sha, owner_kind, owner_name, person_id)
  select '60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 't-1', 'Pedir harina', 'todo', 's', 'person', 'Carlos', '00000000-0000-0000-0000-00000000000c';
insert into public.agent_runs (id, org_id, agent_id, state, origin) values
  ('70000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'running', 'schedule');
insert into public.invitations (org_id, email, role, invited_by, invited_by_name)
  select '10000000-0000-0000-0000-000000000001', 'dani@example.com', 'member', '00000000-0000-0000-0000-00000000000a', 'Ana';

create function pg_temp.act_as(who text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000000' || who, 'role', 'authenticated')::text, true);
$$;

-- Every row of an organisation the caller can read, in every table there is.
create function pg_temp.rows_seen(target uuid) returns bigint language plpgsql as $$
declare
  t record;
  n bigint;
  total bigint := 0;
begin
  for t in
    select c.oid::regclass as tbl, a.attname as col from pg_class c
    join pg_namespace s on s.oid = c.relnamespace and s.nspname in ('public', 'health')
    join pg_attribute a on a.attrelid = c.oid and not a.attisdropped
      and (a.attname = 'org_id' or (c.oid = 'public.organizations'::regclass and a.attname = 'id'))
    where c.relkind in ('r', 'v', 'm') and has_table_privilege('authenticated', c.oid, 'select')
      -- What is addressed to an outsider: they may still read that they were invited.
      and c.oid <> 'public.invitations'::regclass
  loop
    execute format('select count(*) from %s where %I = $1', t.tbl, t.col) into n using target;
    total := total + n;
  end loop;
  return total;
end;
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- Who closes it ------------------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('c');
select throws_ok($$ select public.close_organization('10000000-0000-0000-0000-000000000001', 'Panadería Sol') $$, '42501', null, 'a member doesn''t close it');
select pg_temp.act_as('d');
select throws_ok($$ select public.close_organization('10000000-0000-0000-0000-000000000001', 'Panadería Sol') $$, '42501', null, 'nor another organisation''s owner');
select throws_ok($$ select public.close_organization(null, 'x') $$, '42501', null, 'nor anyone nothing');
select pg_temp.act_as('a');
select throws_ok($$ select public.close_organization('10000000-0000-0000-0000-000000000001', 'Panaderia') $$, '22023', null, 'its name is typed');
select throws_ok($$ select public.close_organization('10000000-0000-0000-0000-000000000001', null) $$, '22023', null, '... and not left out');
select cmp_ok(pg_temp.rows_seen('10000000-0000-0000-0000-000000000001'), '>', 8::bigint, 'an owner sees it whole');
select is(public.close_organization('10000000-0000-0000-0000-000000000001', ' panadería sol '), now() + interval '30 days', 'an owner closes it, for 30 days');
select throws_ok($$ select public.close_organization('10000000-0000-0000-0000-000000000001', 'Panadería Sol') $$, '42501', null, 'closed once');

-- While it closes ----------------------------------------------------------------------------------------------------
select is(pg_temp.rows_seen('10000000-0000-0000-0000-000000000001'), 0::bigint, 'who closed it sees nothing of it, in any table');
select pg_temp.act_as('c');
select is(pg_temp.rows_seen('10000000-0000-0000-0000-000000000001'), 0::bigint, 'nor a member');
select results_eq($$ select name, role, closes_on from public.my_closing_organizations() $$, $$ values ('Panadería Sol'::text, 'member'::text, now() + interval '30 days') $$, 'but they see when it goes');
select throws_ok($$ select public.reopen_organization('10000000-0000-0000-0000-000000000001') $$, '42501', null, 'a member doesn''t bring it back');
select throws_ok($$ select public.create_export_link('10000000-0000-0000-0000-000000000001') $$, '42501', null, 'nor exports it');
select pg_temp.act_as('d');
select is((select count(*) from public.my_closing_organizations()), 0::bigint, 'an outsider doesn''t see it closing');
select throws_ok($$ select public.accept_invitation((select id from public.invitations where email = 'dani@example.com')) $$, '55000', null, 'nobody joins it');
select throws_ok($$ select public.reopen_organization('10000000-0000-0000-0000-000000000002') $$, '42501', null, 'what is open is not brought back');
select cmp_ok(pg_temp.rows_seen('10000000-0000-0000-0000-000000000002'), '>', 4::bigint, 'another organisation goes on');
select pg_temp.act_as('b');
select matches(public.create_export_link('10000000-0000-0000-0000-000000000001'), '^gex_', 'the other owner still exports it');
select throws_ok($$ select public.begin_closing() $$, '42501', null, 'nobody signed in starts a deletion');
select throws_ok($$ select public.finish_closing(gen_random_uuid(), '10000000-0000-0000-0000-000000000001', '{}') $$, '42501', null, '... nor ends one');
select throws_ok($$ select public.start_closing('10000000-0000-0000-0000-000000000002', null, now()) $$, '42501', null, '... nor closes by the inner door');
select throws_ok($$ select public.close_again_after_restore('10000000-0000-0000-0000-000000000002', now() - interval '40 days') $$, '42501', null, '... nor by the one for backups');
select throws_ok($$ select * from public.closing_members $$, '42501', null, 'the list of who was in it is nobody''s to read');
reset role;

select is((select outcome from public.open_export_link((select token_hash from public.export_links where person_id = '00000000-0000-0000-0000-00000000000b'), 60)), 'ok', 'their link opens');
select results_eq($$ select org_id, state from public.messages where id::text like '40000000%' order by id $$,
  $$ values ('10000000-0000-0000-0000-000000000001'::uuid, 'done'::text), ('10000000-0000-0000-0000-000000000002', 'working') $$, 'what was being written stopped, there only');
select is((select state || ' ' || ending from public.agent_runs where id = '70000000-0000-0000-0000-000000000001'), 'failed organisation_closing', 'the run under way ended');
select results_eq($$ select user_id, body from public.push_outbox where sent_at is null and collapse_id like 'closing:%' $$,
  $$ values ('00000000-0000-0000-0000-00000000000b'::uuid, 'Ana ha cerrado Panadería Sol. Puedes recuperarla durante 30 días.'::text) $$, 'only the other owner is told');
select throws_ok($$ insert into public.messages (thread_id, org_id, author_kind, author_agent, author_name, parts) values ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent', '20000000-0000-0000-0000-000000000001', 'Caja', '[]') $$, '55000', null, 'nothing is said in it, not even by the engine');
select throws_ok($$ insert into public.agent_runs (org_id, agent_id, state, origin) values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'running', 'schedule') $$, '55000', null, '... and nothing runs');

-- Not before its day -------------------------------------------------------------------------------------------------
select is((select count(*) from public.begin_closing()), 0::bigint, 'not deleted before its day');
insert into public.organisation_closings (id, org_id, closed_at) values ('80000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', now());
select throws_ok($$ select public.finish_closing('80000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '{}') $$, '55000', null, '... even with a slip');
delete from public.organisation_closings;

-- Brought back -------------------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('b');
select lives_ok($$ select public.reopen_organization('10000000-0000-0000-0000-000000000001') $$, 'any owner brings it back');
select cmp_ok(pg_temp.rows_seen('10000000-0000-0000-0000-000000000001'), '>', 8::bigint, 'and sees it whole');
reset role;
select results_eq($$ select display_name, role from public.memberships where org_id = '10000000-0000-0000-0000-000000000001' order by 1 $$,
  $$ values ('Ana'::text, 'owner'::text), ('Bea', 'owner'), ('Carlos', 'member') $$, 'with everyone as they were');
select is((select reports_to from public.agents where id = '20000000-0000-0000-0000-000000000001'), '00000000-0000-0000-0000-00000000000c'::uuid, 'their agents');
select is((select person_id from public.plan_tasks where id = '60000000-0000-0000-0000-000000000001'), '00000000-0000-0000-0000-00000000000c'::uuid, 'and their tasks');
select is((select count(*) from public.closing_members), 0::bigint, 'and nothing kept of the closing');

-- After a backup is restored -----------------------------------------------------------------------------------------
select ok(public.close_again_after_restore('10000000-0000-0000-0000-000000000001', now() - interval '31 days'), 'closed in the backup, its day already past');
select throws_ok($$ select public.close_again_after_restore('10000000-0000-0000-0000-000000000002', now() - interval '29 days') $$, '22023', null, 'one whose 30 days hadn''t passed is not closed by this door');
select throws_ok($$ select public.delay_closings_after_restore(null) $$, '22023', null, 'the slips are always said');
select is(public.delay_closings_after_restore(array['10000000-0000-0000-0000-000000000001'::uuid]), 0, 'one with a slip goes on');
select is(public.delay_closings_after_restore('{}'), 1, 'one without, which may have been brought back, waits');
select is((select closes_on from public.organizations where id = '10000000-0000-0000-0000-000000000001'), now() + interval '30 days', '... its 30 days again');
set local role authenticated;
select pg_temp.act_as('a');
select public.reopen_organization('10000000-0000-0000-0000-000000000001') \g /dev/null
reset role;

-- Its day ------------------------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('a');
select public.close_organization('10000000-0000-0000-0000-000000000001', 'Panadería Sol') \g /dev/null
reset role;
update public.organizations set closes_on = now() where id = '10000000-0000-0000-0000-000000000001';
create temp table begun as select * from public.begin_closing();
select results_eq($$ select org_id from begun $$, $$ values ('10000000-0000-0000-0000-000000000001'::uuid) $$, 'on its day it begins');
select is((select count(*) from public.begin_closing()), 0::bigint, 'one being deleted is nobody else''s');
update public.organisation_closings set leased_until = now();
select is((select slip from public.begin_closing()), (select slip from begun), 'begun again once let go, it is the same slip');
set local role authenticated;
select throws_ok($$ select public.reopen_organization('10000000-0000-0000-0000-000000000001') $$, '55000', null, 'and it no longer comes back');
reset role;
select throws_ok($$ select public.finish_closing((select slip from begun), '10000000-0000-0000-0000-000000000002', '{}') $$, '55000', null, 'its slip deletes no other');
insert into storage.objects (bucket_id, name) values ('documents', '10000000-0000-0000-0000-000000000001/t/m/a.pdf');
select throws_ok($$ select public.finish_closing((select slip from begun), '10000000-0000-0000-0000-000000000001', '{}') $$, '55000', null, 'its row waits for its files');
set local storage.allow_delete_query = 'true';
delete from storage.objects where name like '10000000-0000-0000-0000-000000000001/%';
select public.finish_closing((select slip from begun), '10000000-0000-0000-0000-000000000001', '{"files": 1}') \g /dev/null
select results_eq($$ select id from public.organizations where id::text like '10000000%' $$, $$ values ('10000000-0000-0000-0000-000000000002'::uuid) $$, 'then it goes, and only it');
select results_eq($$ select org_id, finished_at is not null, counts from public.organisation_closings $$,
  $$ values ('10000000-0000-0000-0000-000000000001'::uuid, true, '{"files": 1}'::jsonb) $$, 'its slip stays, done');

select * from finish();
rollback;
