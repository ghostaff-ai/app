-- The worn parts are downloaded, not bundled in the app (ghost-creator.md), so the app doesn't grow with each new
-- hat and a new part needs no new build: public.ghost_parts becomes the one list of parts there are, which the app,
-- the main agent's settings tool and set_agent_appearance all read. Each row carries what the screen shows (its
-- name, its place in its slot's row) and its model: a file in the public bucket `ghost-parts`, named after its
-- content (<part>-<sha256's first 12>.glb, scripts/ghost-parts.sh), so a name never serves two contents and no cache
-- ever holds a stale part. `scripts/ghost-parts.sh upload` puts supabase/storage/ghost-parts/ there, and each
-- deploy checks every file is served before its migrations run.
--
-- Not an organisation's data: one list for everyone, readable by anyone signed in, written only by migrations. The
-- bucket is public to read (a part is no secret) and has no write policy: only the service role uploads.
-- A build from before this reads none of it: it has the eight parts bundled, as before.

alter table public.ghost_parts
  add column name text,
  add column position integer,
  add column model text,
  add column model_bytes integer;

update public.ghost_parts g set name = v.name, position = v.position, model = v.model, model_bytes = v.model_bytes
from (values
  ('bun', 'Moño', 10, 'bun-4c8f44044bcf.glb', 197656),
  ('beret', 'Boina', 20, 'beret-1543173a7854.glb', 166316),
  ('headphones', 'Cascos', 30, 'headphones-6b662f3d99d4.glb', 255592),
  ('collar-tie', 'Cuello y corbata', 40, 'collar-tie-cacb0f102c84.glb', 225420),
  ('scarf', 'Bufanda', 50, 'scarf-e1f91709138c.glb', 422788),
  ('badge', 'Acreditación', 60, 'badge-c83329b159b6.glb', 129084),
  ('jacket', 'Chaqueta', 70, 'jacket-bee0b5141d1a.glb', 714236),
  ('pocket', 'Bolsillo', 80, 'pocket-a877d32474d1.glb', 235012)
) as v(part, name, position, model, model_bytes)
where g.part = v.part;

alter table public.ghost_parts
  alter column name set not null,
  alter column position set not null,
  alter column model set not null,
  alter column model_bytes set not null,
  add constraint ghost_parts_part_check check (part ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  add constraint ghost_parts_name_check check (btrim(name) <> ''),
  add constraint ghost_parts_model_check check (model ~ ('^' || part || '-[0-9a-f]{12}\.glb$')),
  add constraint ghost_parts_model_bytes_check check (model_bytes > 0),
  add constraint ghost_parts_position_key unique (position);

grant select on public.ghost_parts to authenticated;
create policy "anyone signed in reads the parts there are"
  on public.ghost_parts for select to authenticated
  using (true);

insert into storage.buckets (id, name, public, file_size_limit)
values ('ghost-parts', 'ghost-parts', true, 5242880)
on conflict (id) do nothing;
