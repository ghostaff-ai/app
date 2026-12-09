-- A file filed in the organisation's memory (20261209700000_filed_documents.sql): a member who
-- can't read its chat opens it once a note of `memoria/empresa/` links it whole; not from an agent's
-- own memory, not from a link that only starts the same, not from another organisation's note, and
-- nobody outside the organisation.
begin;
select plan(7);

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
-- Finanzas, whose chat Bea doesn't see.
insert into public.agents (id, org_id, name, ghost, department, member_default) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Finanzas', 'finanzas', 'finanzas', 'none');

create temporary table docs (name text primary key, path text) on commit drop;
grant all on docs to authenticated, service_role;
insert into docs
select 'factura', '10000000-0000-0000-0000-000000000001/' || public.agent_chat('20000000-0000-0000-0000-000000000001') || '/40000000-0000-0000-0000-000000000001/factura.pdf'
union all
select 'contrato', '10000000-0000-0000-0000-000000000001/' || public.agent_chat('20000000-0000-0000-0000-000000000001') || '/40000000-0000-0000-0000-000000000002/contrato.pdf';

insert into public.messages (id, thread_id, org_id, author_kind, author_user, author_name, parts) values
  ('40000000-0000-0000-0000-000000000001', public.agent_chat('20000000-0000-0000-0000-000000000001'), '10000000-0000-0000-0000-000000000001', 'person',
   '00000000-0000-0000-0000-00000000000a', 'Ana', '[{"type": "document", "path": "p1", "mediaType": "application/pdf", "name": "factura.pdf", "size": 2400}]'),
  ('40000000-0000-0000-0000-000000000002', public.agent_chat('20000000-0000-0000-0000-000000000001'), '10000000-0000-0000-0000-000000000001', 'person',
   '00000000-0000-0000-0000-00000000000a', 'Ana', '[{"type": "document", "path": "p2", "mediaType": "application/pdf", "name": "contrato.pdf", "size": 2400}]');
insert into storage.objects (bucket_id, name) select 'documents', path from docs;

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select count(*) from storage.objects where bucket_id = 'documents'), 0::bigint, 'a member opens no file of a chat she can''t read');

reset role;
-- Only a link that starts the same in the memory, the whole link in Finanzas's own memory and in
-- another organisation's memory.
insert into public.record_files (org_id, path, content, sha, size) values
  ('10000000-0000-0000-0000-000000000001', 'memoria/empresa/facturas/borrador.md',
   'Copia: [factura](/documentos/' || (select path from docs where name = 'factura') || '.bak)', 's1', 10),
  ('10000000-0000-0000-0000-000000000001', 'memoria/agentes/finanzas/contratos.md',
   'El contrato: [contrato.pdf](/documentos/' || (select path from docs where name = 'contrato') || ')', 's2', 10),
  ('10000000-0000-0000-0000-000000000002', 'memoria/empresa/robado.md',
   '[factura.pdf](/documentos/' || (select path from docs where name = 'factura') || ')', 's3', 10);
set local role authenticated;
select is((select count(*) from storage.objects where bucket_id = 'documents'), 0::bigint, '... nor one only an agent''s memory, a longer link or another organisation''s note names');

reset role;
insert into public.record_files (org_id, path, content, sha, size, updated_by) values
  ('10000000-0000-0000-0000-000000000001', 'memoria/empresa/facturas/2026-12-acme.md',
   E'# Factura de Acme\n\nAna la pasó el 9 de diciembre: [factura.pdf](/documentos/' || (select path from docs where name = 'factura') || E').\n\n1.200 €.', 's4', 80, 'Dirección (por Ana)');
set local role authenticated;
select results_eq($$ select name from storage.objects where bucket_id = 'documents' $$, $$ select path from docs where name = 'factura' $$, 'once filed in the organisation''s memory, she opens it, and only it');
select is(public.can_read_document((select path from docs where name = 'factura')), true, '... as can_read_document says');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select is((select count(*) from storage.objects where bucket_id = 'documents'), 0::bigint, 'another organisation opens nothing, filed or not, even linked from its own memory');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is((select count(*) from storage.objects where bucket_id = 'documents'), 2::bigint, 'who reads the chat opens both, as before');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is(public.can_read_document('10000000-0000-0000-0000-000000000001/not-a-path/factura.pdf'), false, 'a path of any other shape opens nothing');

select * from finish();
rollback;
