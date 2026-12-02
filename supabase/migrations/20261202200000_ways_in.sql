-- Ways in (docs/plans/ongoing/direccion-goes-after-you.md, «Proposing a way in»): Dirección proposes
-- one way for what a person lives to reach it (connect the mail, forward from WhatsApp…), one at a
-- time, and never again after a no. One row per space and way: when it was last proposed, and how
-- it was answered. The engine proposes (service role); a member answers from the card. A no, and a
-- way done, are kept for good: that is a promise to the person, not a judgment left to the model.

create table public.ways_in (
  org_id uuid not null references public.organizations (id) on delete cascade,
  -- The catalogue in packages/shared/src/waysIn.ts.
  way text not null check (way in ('correo', 'calendario', 'whatsapp', 'compartir', 'preguntas')),
  offered_at timestamptz not null default now(),
  offered_to uuid references auth.users (id) on delete set null,
  -- `yes`: they went for it; `no`: never again; `done`: they followed its steps.
  answer text check (answer in ('yes', 'no', 'done')),
  answered_at timestamptz,
  answered_by uuid references auth.users (id) on delete set null,
  primary key (org_id, way)
);

alter table public.ways_in enable row level security;

create policy "members read their space's ways in"
  on public.ways_in for select to authenticated
  using (public.is_member(org_id));

revoke insert, update, delete, truncate on public.ways_in from anon, authenticated;

/**
 * A member answers Dirección's proposal from its card. A way proposed and not answered takes any
 * answer; «yes» may still become «no» or «done»; «no» and «done» stay.
 */
create function public.answer_way_in(target_org uuid, target_way text, answer text)
returns public.ways_in
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.ways_in;
begin
  if not public.is_member(target_org) then
    raise exception 'not a member of this space' using errcode = '42501';
  end if;
  if answer is null or answer not in ('yes', 'no', 'done') then
    raise exception 'the answer is yes, no or done' using errcode = '22023';
  end if;
  select * into w from public.ways_in x where x.org_id = target_org and x.way = target_way for update;
  if not found then
    raise exception 'nothing was proposed' using errcode = 'P0002';
  end if;
  if w.answer in ('no', 'done') then
    return w;
  end if;
  update public.ways_in x
  set answer = answer_way_in.answer, answered_at = now(), answered_by = auth.uid()
  where x.org_id = target_org and x.way = target_way
  returning * into w;
  return w;
end;
$$;

revoke execute on function public.answer_way_in(uuid, text, text) from public, anon;
grant execute on function public.answer_way_in(uuid, text, text) to authenticated;
