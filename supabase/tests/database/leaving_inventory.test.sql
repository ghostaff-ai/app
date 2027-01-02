-- Where an organisation's and a person's data lives, and that each place has a way out
-- (docs/plans/ideas/leave-and-export.md). Read from the catalog, so a table, a bucket or a column that keeps
-- somebody's name fails here the moment its migration lands, until someone says what happens to it when
-- the organisation closes or the person goes. What to do with a kept name is the plan's; this keeps the list whole.
-- It can't see a name inside a json column (messages.parts quotes people by name): those are listed in the plan.
begin;
select plan(16);

create function pg_temp.app_tables() returns table (tbl regclass) language sql stable as $$
  select c.oid::regclass from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p')
    -- Every schema but Supabase's own, as in catalog_invariants.test.sql.
    and n.nspname not like 'pg\_%'
    and n.nspname <> all (array[
      'auth', 'storage', 'realtime', '_realtime', 'supabase_functions', 'supabase_migrations',
      'extensions', 'vault', 'graphql', 'graphql_public', 'pgbouncer', 'net', 'cron',
      'pgsodium', 'pgsodium_masks', '_analytics', 'information_schema'])
$$;

-- The tables whose every row goes when a row of `root` does: a foreign key that cascades, on columns that are
-- never null, to `root` or to a table that itself goes.
create function pg_temp.goes_with(root regclass) returns setof regclass language sql stable as $$
  with recursive gone as (
    select root as tbl
    union
    select x.conrelid::regclass
    from gone g
    join pg_constraint x on x.contype = 'f' and x.confdeltype = 'c' and x.confrelid = g.tbl
    where not exists (
      select 1 from pg_attribute a where a.attrelid = x.conrelid and a.attnum = any (x.conkey) and not a.attnotnull
    )
  )
  select tbl from gone where tbl in (select t.tbl from pg_temp.app_tables() t)
$$;

-- Neither an organisation's nor a person's: each says why, and how it empties.
create temp table neither (tbl text primary key, why text not null);
insert into neither values
  ('ghost_parts', 'the catalogue of what a ghost can wear: ours, the same for everyone'),
  ('usage_exports', 'which days are in BigQuery: no organisation, no person'),
  ('app_builds', 'the builds of the app people can install: ours, the same for everyone, one row per native change'),
  ('channel_messages', 'ids of messages WhatsApp and Instagram already delivered, no sender: nothing leads to a person'),
  ('organisation_closings', 'the slips of what was deleted for good, ids and counts and no name: they must outlive it'),
  ('guided_secret_orphans', 'secrets waiting to leave the vault: it must outlive its organisation, and the tick empties it'),
  ('connection_secret_orphans', 'secrets waiting to leave the vault: it must outlive its organisation, and the tick empties it');

create function pg_temp.without_a_way_out() returns text[] language sql stable as $$
  select array(
    select t.tbl::text from pg_temp.app_tables() t
    where t.tbl not in (select pg_temp.goes_with('public.organizations'))
      and t.tbl not in (select pg_temp.goes_with('auth.users'))
      and t.tbl::text not in (select n.tbl from neither n)
    order by 1
  )
$$;

-- 1. Every table empties with its organisation or its person.
select is(pg_temp.without_a_way_out(), '{}'::text[],
  'every table goes with its organisation or its person (else: a cascading, not null foreign key, or a line in «neither»)');
select is(
  array(select n.tbl from neither n
        where to_regclass(n.tbl) is null
           or to_regclass(n.tbl) in (select pg_temp.goes_with('public.organizations'))
           or to_regclass(n.tbl) in (select pg_temp.goes_with('auth.users')) order by 1),
  '{}'::text[], 'nothing is listed as «neither» that is gone or has a way out');

-- 2. A row that names an organisation goes with it, even when it is a person's too. One whose org_id is null
--    (a notice about the account itself) is the person's alone.
select is(
  array(
    select t.tbl::text from pg_temp.app_tables() t
    join pg_attribute a on a.attrelid = t.tbl and a.attname = 'org_id' and not a.attisdropped
    where t.tbl not in (select pg_temp.goes_with('public.organizations'))
      and not exists (select 1 from pg_constraint x where x.contype = 'f' and x.conrelid = t.tbl and x.conkey = array[a.attnum]
                        and x.confrelid = 'public.organizations'::regclass and x.confdeltype = 'c')
      and t.tbl::text not in (select n.tbl from neither n)
    order by 1
  ),
  '{}'::text[], 'every table with an org_id goes with the organisation, not only with the person');

-- 3. Nobody is held back: a foreign key to a person or an organisation cascades or lets go.
select is(
  array(
    select x.conrelid::regclass::text || '.' || x.conname from pg_constraint x
    where x.contype = 'f' and x.confrelid in ('auth.users'::regclass, 'public.organizations'::regclass)
      and x.conrelid in (select t.tbl from pg_temp.app_tables() t)
      and x.confdeltype not in ('c', 'n')
    order by 1
  ),
  '{}'::text[], 'no foreign key keeps a person or an organisation from being deleted');
select is(
  array(
    select x.conrelid::regclass::text || '.' || a.attname from pg_constraint x
    join pg_attribute a on a.attrelid = x.conrelid and a.attnum = any (coalesce(nullif(x.confdelsetcols, '{}'), x.conkey))
    where x.contype = 'f' and x.confdeltype = 'n' and a.attnotnull
      and x.conrelid in (select t.tbl from pg_temp.app_tables() t)
    order by 1
  ),
  '{}'::text[], 'no foreign key would set a not null column to null, which refuses the delete');

-- 4. Every text column that can hold a person's name or a way to reach them. The foreign key lets go of the
--    person; this text stays. A new one is added here, and to the plan's table of what happens to it.
create temp table personal_text (col text primary key, whose text not null check (whose in ('member', 'outsider', 'not_a_person')));
insert into personal_text values
  ('memberships.display_name', 'member'), ('closing_members.display_name', 'member'), ('profiles.full_name', 'member'), ('messages.author_name', 'member'), ('episode_comments.author_name', 'member'),
  ('invitations.email', 'member'), ('invitations.invited_by_name', 'member'),
  ('decisions.answered_by_name', 'member'), ('decisions.proposed_by', 'member'),
  ('answers.answered_by_name', 'member'),
  ('tray_items.answered_by_name', 'member'), ('tray_item_answers.answered_by_name', 'member'),
  ('collection_items.moved_by_name', 'member'),
  ('agent_actions.decided_by_name', 'member'), ('agent_actions.undone_by_name', 'member'),
  ('plan_milestones.proposed_by', 'member'), ('plan_tasks.proposed_by', 'member'), ('plan_tasks.owner_name', 'member'),
  ('connections.connected_by_name', 'member'), ('connections.hint', 'member'),
  ('connector_requests.requested_by_name', 'member'),
  ('org_secrets.stored_by_name', 'member'), ('org_secrets.pending_by_name', 'member'),
  ('record_files.updated_by', 'member'),
  ('external_parties.name', 'outsider'), ('external_parties.email', 'outsider'), ('external_parties.phone', 'outsider'),
  ('external_parties.added_by_name', 'member'), ('external_parties.proposed_by_name', 'member'),
  ('leads.name', 'outsider'), ('leads.email', 'outsider'), ('leads.phone', 'outsider'),
  ('code_commits.author', 'outsider'), -- a commit's author as GitHub names them, tied to no account
  ('channel_links.external_id', 'member'), ('health.sources.external_user_id', 'member'), ('product_events.actor', 'member'),
  ('cloud_accounts.email', 'not_a_person'), ('agent_cloud_accounts.email', 'not_a_person'),
  ('organizations.name', 'not_a_person'), ('agents.name', 'not_a_person'), ('agents.job_name', 'not_a_person'),
  ('agent_drafts.name', 'not_a_person'), ('messages.author_kind', 'not_a_person'), ('episode_comments.author_kind', 'not_a_person'), ('plan_tasks.owner_kind', 'not_a_person'),
  ('connector_requests.name', 'not_a_person'), ('account_asks.name', 'not_a_person'), ('org_secrets.name', 'not_a_person'),
  ('answer_keys.name', 'not_a_person'), ('outside_events.sender', 'not_a_person'), ('trays.name', 'not_a_person'),
  ('collections.name', 'not_a_person'), ('programs.name', 'not_a_person'), ('product_events.name', 'not_a_person'),
  ('ghost_parts.name', 'not_a_person'), ('health.records.external_id', 'not_a_person');

create function pg_temp.unlisted_personal_text() returns text[] language sql stable as $$
  select array(
    select t.tbl::text || '.' || a.attname from pg_temp.app_tables() t
    join pg_attribute a on a.attrelid = t.tbl and a.attnum > 0 and not a.attisdropped
    where a.atttypid in ('text'::regtype, 'varchar'::regtype)
      and a.attname ~ '(name|_by|mail|phone|mobile|contact|address|author|sender|person|owner|user|actor|external_id|hint|surname|iban|birth)'
      and t.tbl::text || '.' || a.attname not in (select p.col from personal_text p)
    order by 1
  )
$$;
select is(pg_temp.unlisted_personal_text(), '{}'::text[],
  'every text column that keeps a person''s name, mail or phone is listed');
select is(
  array(select p.col from personal_text p
        where not exists (select 1 from pg_attribute a where a.attrelid = to_regclass(regexp_replace(p.col, '\.[^.]+$', ''))
                            and a.attname = substring(p.col from '[^.]+$') and not a.attisdropped) order by 1),
  '{}'::text[], 'no listed column is gone');

-- 5. An id with no foreign key outlives whoever it names, so each is known to name no person, or for how long it does.
create function pg_temp.loose_ids() returns text[] language sql stable as $$
  select array(
    select t.tbl::text || '.' || a.attname from pg_temp.app_tables() t
    join pg_attribute a on a.attrelid = t.tbl and a.attnum > 0 and not a.attisdropped
    where a.atttypid = 'uuid'::regtype and a.attname <> 'id'
      and not exists (select 1 from pg_constraint x where x.contype = 'f' and x.conrelid = t.tbl and a.attnum = any (x.conkey))
      and t.tbl::text || '.' || a.attname <> all (array[
        'conversation_summaries.through_message', 'general_digests.through_message', -- how far a summary read
        'answers.decision_id', 'lesson_reviews.review_id', 'decisions.answer_message', -- rows of the same organisation
        'account_closings.left_space',                                               -- goes with the account
        'organisation_closings.org_id',                                              -- the slip of its deletion
        'connection_exits.left_by',                                                  -- until the tick disconnects their account
        'guided_secret_orphans.org_id', 'connection_secret_orphans.org_id'])        -- «neither», above
    order by 1
  )
$$;
select is(pg_temp.loose_ids(), '{}'::text[], 'every id without a foreign key is known, and none is kept of a person who is gone');

-- 6. Every bucket of files, and the first folder that says whose they are. Files don't go with a row: whoever
--    closes an organisation removes these folders through the Storage API.
select results_eq(
  $$ select b.id from storage.buckets b order by b.id $$,
  $$ values ('avatars'),         -- <person>/… and orgs/<org>/… (the logo)
            ('documents'),       -- <org>/<thread>/<message>/…
            ('ghost-parts'),     -- ours, public, nobody's data
            ('run-transcripts'), -- <org>/<agent>/…, 90 days
            ('voice-notes')      -- <org>/<thread>/…
  $$,
  'every bucket is known, with whose folder comes first');

-- 7. For real: an organisation deleted whole, with a chat, a helper under a boss and answered work, leaves no row.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com');
insert into public.organizations (id, slug, name, created_by) values
  ('10000000-0000-0000-0000-000000000001', 'cierra', 'Cierra', '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-000000000002', 'sigue', 'Sigue', '00000000-0000-0000-0000-00000000000a');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'member', 'Bea');
insert into public.agents (id, org_id, name, ghost, department, reports_to, reports_to_agent) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Jefa', 'base', 'direccion', '00000000-0000-0000-0000-00000000000a', null),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Ayudante', 'base', 'direccion', null, '20000000-0000-0000-0000-000000000001'),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Vecina', 'base', 'direccion', null, null);
insert into public.threads (id, org_id, agent_id, title) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Jefa'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000003', 'Vecina');
insert into public.messages (id, thread_id, org_id, author_kind, author_user, author_name, parts) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'person', '00000000-0000-0000-0000-00000000000a', 'Ana', '[{"type":"text","text":"hola"}]'),
  ('40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'person', '00000000-0000-0000-0000-00000000000b', 'Bea', '[{"type":"text","text":"hola"}]');
insert into public.decisions (org_id, record_id, source_path, area, kind, question, context, proposed_by, created_on, agent_id) values
  ('10000000-0000-0000-0000-000000000001', 'd-1', 'por-decidir/d-1.yaml', 'seo', 'titulo-web', '¿?', 'ctx', 'seo', '2026-12-23', '20000000-0000-0000-0000-000000000002');
insert into public.connections (org_id, kind, provider, method, hint, connected_by, connected_by_name, for_agents) values
  ('10000000-0000-0000-0000-000000000001', 'account', 'banco', 'psd2', 'CaixaBank', '00000000-0000-0000-0000-00000000000a', 'Ana', true);

create function pg_temp.rows_left(target uuid) returns text[] language plpgsql as $$
declare
  t record;
  n bigint;
  out text[] := '{}';
begin
  for t in select x.tbl from pg_temp.app_tables() x join pg_attribute a on a.attrelid = x.tbl and a.attname = 'org_id' and not a.attisdropped order by 1 loop
    execute format('select count(*) from %s where org_id = $1', t.tbl) into n using target;
    if n > 0 then out := out || t.tbl::text; end if;
  end loop;
  return out;
end;
$$;

delete from public.organizations where id = '10000000-0000-0000-0000-000000000001';
set constraints all immediate;
select is(pg_temp.rows_left('10000000-0000-0000-0000-000000000001'), array['connection_secret_orphans'],
  'an organisation deleted whole leaves only its bank''s secret, waiting to leave the vault');

-- 8. A person deleted: what they wrote stays in the organisation, no longer tied to them.
delete from auth.users where id = '00000000-0000-0000-0000-00000000000b';
select results_eq(
  $$ select author_user is null, author_name from public.messages where id = '40000000-0000-0000-0000-000000000003' $$,
  $$ values (true, 'Bea') $$,
  'a deleted person''s message stays in the chat, with the name it was signed with and no person behind it');
select is((select count(*) from public.memberships where user_id = '00000000-0000-0000-0000-00000000000b'), 0::bigint,
  '... and they belong to nothing');

-- 9. The checks above can fail: a table, in a schema of its own, and columns nobody thought of are all named.
create schema zz_new;
create table zz_new.forgotten (org_id uuid not null, person uuid, contact text);
select is(pg_temp.without_a_way_out(), array['zz_new.forgotten'], 'a new table with no way out is caught');
select is(pg_temp.unlisted_personal_text(), array['zz_new.forgotten.contact'], 'a new column that keeps a name is caught');
select is(pg_temp.loose_ids(), array['zz_new.forgotten.org_id', 'zz_new.forgotten.person'], 'a new id tied to nobody is caught');
select is(
  array(select t.tbl::text from pg_temp.app_tables() t where t.tbl::text = 'zz_new.forgotten'),
  array['zz_new.forgotten'], 'a new schema is walked without being named here');

select * from finish();
rollback;
