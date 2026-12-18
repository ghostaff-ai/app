-- Programme covers (20261218600000_program_covers.sql, docs/plans/ongoing/agent-images.md slice 3): a person who
-- may talk to the agent gives its programme one of the agent's images as cover; anyone else is refused; the cover
-- is an image the programme's agent posted in its organisation; whoever sees the agent reads the cover, even when
-- it was posted in a chat they don't see; another organisation reads nothing.
begin;
select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'beto@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'dani@example.com');
insert into public.organizations (id, slug, name) values
  ('10000000-0000-0000-0000-000000000001', 'panaderia', 'Panadería'),
  ('10000000-0000-0000-0000-000000000002', 'taller', 'Taller');
insert into public.memberships (org_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner', 'Ana'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member', 'Beto'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'member', 'Dani'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner', 'Carla');
insert into public.agents (id, org_id, name, ghost, department) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Productor', 'base', 'marketing'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Legal', 'base', 'legal'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Radio', 'redes', 'marketing');
-- Beto may only read Productor and doesn't see Legal; Dani talks to Productor.
insert into public.agent_access (org_id, agent_id, user_id, level) values
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'talk'),
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'read'),
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'none');
insert into public.threads (id, org_id, agent_id, title) values
  ('60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'Productor'),
  ('60000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'Legal'),
  ('60000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000003', 'Radio');
-- Productor's covers: one in its own chat, one it posted in Legal's chat (which Beto doesn't see). Legal's own
-- image, a PDF of Productor's, and an image of another organisation's.
insert into public.messages (id, thread_id, org_id, author_kind, author_agent, author_name, parts) values
  ('70000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent', '30000000-0000-0000-0000-000000000001', 'Productor',
   '[{"type":"document","path":"10000000-0000-0000-0000-000000000001/60000000-0000-0000-0000-000000000001/70000000-0000-0000-0000-000000000001/Portada.png","mediaType":"image/png","name":"Portada.png","size":10}]'),
  ('70000000-0000-0000-0000-000000000002', '60000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'agent', '30000000-0000-0000-0000-000000000001', 'Productor',
   '[{"type":"document","path":"10000000-0000-0000-0000-000000000001/60000000-0000-0000-0000-000000000002/70000000-0000-0000-0000-000000000002/Otra.png","mediaType":"image/png","name":"Otra.png","size":10}]'),
  ('70000000-0000-0000-0000-000000000003', '60000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'agent', '30000000-0000-0000-0000-000000000002', 'Legal',
   '[{"type":"document","path":"10000000-0000-0000-0000-000000000001/60000000-0000-0000-0000-000000000002/70000000-0000-0000-0000-000000000003/Legal.png","mediaType":"image/png","name":"Legal.png","size":10}]'),
  ('70000000-0000-0000-0000-000000000004', '60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'agent', '30000000-0000-0000-0000-000000000001', 'Productor',
   '[{"type":"document","path":"10000000-0000-0000-0000-000000000001/60000000-0000-0000-0000-000000000001/70000000-0000-0000-0000-000000000004/guion.pdf","mediaType":"application/pdf","name":"guion.pdf","size":10}]'),
  ('70000000-0000-0000-0000-000000000005', '60000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'agent', '30000000-0000-0000-0000-000000000003', 'Radio',
   '[{"type":"document","path":"10000000-0000-0000-0000-000000000002/60000000-0000-0000-0000-000000000003/70000000-0000-0000-0000-000000000005/Radio.png","mediaType":"image/png","name":"Radio.png","size":10}]');
insert into public.programs (id, org_id, agent_id, key, name) values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'la mesa', 'La Mesa');

set local role authenticated;

-- Beto, who only reads Productor, can't set a cover, and can't read the image in Legal's chat yet.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$ select public.set_program_cover('40000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000001') $$, '42501', null, 'a member who only reads the agent does not change its programme''s cover');
select is(public.can_read_document('10000000-0000-0000-0000-000000000001/60000000-0000-0000-0000-000000000002/70000000-0000-0000-0000-000000000002/Otra.png'), false, '... nor reads an image in a chat they don''t see');
select throws_ok($$ update public.programs set cover = null $$, '42501', null, '... nor writes the column');
select throws_ok($$ select public.agent_image_path('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000001') $$, '42501', null, 'only the engine looks an agent''s image up');

-- Dani, who talks to Productor, gives La Mesa one of Productor's images; never another agent's, a PDF or another organisation's.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select is((select cover from public.set_program_cover('40000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000002')),
  '10000000-0000-0000-0000-000000000001/60000000-0000-0000-0000-000000000002/70000000-0000-0000-0000-000000000002/Otra.png', 'who talks to the agent gives its programme one of its images as cover');
select throws_ok($$ select public.set_program_cover('40000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000003') $$, '22023', null, '... never another agent''s image');
select throws_ok($$ select public.set_program_cover('40000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000004') $$, '22023', null, '... nor a file that is not an image');
select throws_ok($$ select public.set_program_cover('40000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000005') $$, '22023', null, '... nor another organisation''s');

-- Now Beto reads the cover, posted in a chat he doesn't see, because he sees the programme; not Legal's image beside it.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is(public.can_read_document('10000000-0000-0000-0000-000000000001/60000000-0000-0000-0000-000000000002/70000000-0000-0000-0000-000000000002/Otra.png'), true, 'whoever sees the programme reads its cover');
select is(public.can_read_document('10000000-0000-0000-0000-000000000001/60000000-0000-0000-0000-000000000002/70000000-0000-0000-0000-000000000003/Legal.png'), false, '... and nothing else of that chat');
select is((select cover from public.programs), '10000000-0000-0000-0000-000000000001/60000000-0000-0000-0000-000000000002/70000000-0000-0000-0000-000000000002/Otra.png', '... and sees which it is');

-- The owner sets it too; another organisation's owner learns nothing.
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is((select cover from public.set_program_cover('40000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000001')),
  '10000000-0000-0000-0000-000000000001/60000000-0000-0000-0000-000000000001/70000000-0000-0000-0000-000000000001/Portada.png', 'an owner gives it another');
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok($$ select public.set_program_cover('40000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000005') $$, 'P0002', null, 'another organisation''s owner does not find the programme');
select is(public.can_read_document('10000000-0000-0000-0000-000000000001/60000000-0000-0000-0000-000000000001/70000000-0000-0000-0000-000000000001/Portada.png'), false, '... nor reads its cover');

select * from finish();
rollback;
