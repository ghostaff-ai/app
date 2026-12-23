-- The link to an organisation's export (20261223670000_organisation_export.sql): only an owner makes one, only the
-- engine opens it, and an organisation's files are its own.
begin;
select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'dani@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000d', 'owner', 'Dani');
create temp table made (n int, token text);
grant all on made to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$ select public.create_export_link('10000000-0000-0000-0000-000000000001') $$, '42501', null, 'a member exports nothing');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select throws_ok($$ select public.create_export_link('10000000-0000-0000-0000-000000000001') $$, '42501', null, 'nor another organisation''s owner');
select throws_ok($$ select public.create_export_link(null) $$, '42501', null, 'nor anyone of nothing');
select throws_ok($$ select * from public.open_export_link('x', 60) $$, '42501', null, 'only the engine opens one');
select throws_ok($$ select * from public.organisation_objects('10000000-0000-0000-0000-000000000002') $$, '42501', null, '... and lists an organisation''s files');
select throws_ok($$ select * from public.export_links $$, '42501', null, 'the links are nobody''s to read');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
insert into made select 1, public.create_export_link('10000000-0000-0000-0000-000000000001');
select matches((select token from made where n = 1), '^gex_[0-9a-f]{64}$', 'an owner gets a link');
insert into made select 2, public.create_export_link('10000000-0000-0000-0000-000000000001');
reset role;

create function pg_temp.opened(which int) returns text language sql as $$
  select o.outcome from public.open_export_link((select encode(sha256(convert_to(token, 'UTF8')), 'hex') from made where n = which), 60) o
$$;
select is((select count(*) from public.export_links where token_hash in (select token from made)), 0::bigint, 'what is kept is not the link');
select is(pg_temp.opened(1), 'gone', 'a new link replaces the one before');
select is(pg_temp.opened(2), 'ok', 'it opens');
select is(pg_temp.opened(2), 'busy', '... once at a time');
update public.export_links set busy_until = now() - interval '1 second';
select is(pg_temp.opened(2), 'ok', '... and again when the first is over, or died');
update public.export_links set busy_until = null, expires_at = now();
select is(pg_temp.opened(2), 'gone', 'not past its 7 days');
update public.export_links set expires_at = now() + interval '1 day';
delete from public.memberships where user_id = '00000000-0000-0000-0000-00000000000a';
select is(pg_temp.opened(2), 'gone', 'nor once whoever asked is no longer there');

insert into storage.objects (bucket_id, name, metadata) values
  ('documents', '10000000-0000-0000-0000-000000000001/t/m/a.pdf', '{"size": 7}'),
  ('voice-notes', '10000000-0000-0000-0000-000000000001/t/m.m4a', '{}'),
  ('run-transcripts', '10000000-0000-0000-0000-000000000001/a/r.jsonl.gz', '{}'),
  ('avatars', 'orgs/10000000-0000-0000-0000-000000000001/logo.png', '{}'),
  ('avatars', '10000000-0000-0000-0000-000000000001/person.png', '{}'),
  ('documents', '10000000-0000-0000-0000-000000000002/t/m/b.pdf', '{}');
select results_eq($$ select bucket_id, name from public.organisation_objects('10000000-0000-0000-0000-000000000001') $$,
  $$ values ('avatars', 'orgs/10000000-0000-0000-0000-000000000001/logo.png'),
            ('documents', '10000000-0000-0000-0000-000000000001/t/m/a.pdf'),
            ('run-transcripts', '10000000-0000-0000-0000-000000000001/a/r.jsonl.gz'),
            ('voice-notes', '10000000-0000-0000-0000-000000000001/t/m.m4a') $$, 'its files in every bucket, and no one else''s');
select results_eq($$ select name from public.organisation_objects('10000000-0000-0000-0000-000000000001', 'avatars', 'orgs/10000000-0000-0000-0000-000000000001/logo.png', 1) $$,
  $$ values ('10000000-0000-0000-0000-000000000001/t/m/a.pdf') $$, 'read on from the last one');
select is((select count(*) from public.organisation_objects(null)), 0::bigint, 'nothing of no organisation');

select * from finish();
rollback;
