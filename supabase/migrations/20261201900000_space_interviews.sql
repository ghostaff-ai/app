-- Dirección's interview of a space (docs/plans/ongoing/direccion-goes-after-you.md, PR 1): in a
-- space's first days Dirección asks, one question at a time, what it needs to know of the person
-- or the company. One row per space: whether it was offered, is going on, finished or was turned
-- down, which topics (packages/shared/src/interview.ts) are answered, and how often the engine
-- has nudged nobody-answered. The questions themselves are Dirección's words in its chat; the
-- answers go to the space's memory.
--
-- Members read their space's row (the chat's header shows the progress). Only the engine writes,
-- with the service role.

create table public.space_interviews (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  -- offered: Dirección asked an existing space whether to do it; open: it is going on;
  -- done: every topic answered; declined: the person said no, or stopped it.
  status text not null check (status in ('offered', 'open', 'done', 'declined')),
  -- The topics answered, by key (interview.ts); the engine checks the keys.
  covered text[] not null default '{}' check (cardinality(covered) <= 20),
  -- Morning nudges in a row with nobody answering (at most 3, then quiet until someone writes).
  nudges integer not null default 0 check (nudges between 0 and 3),
  last_nudged_at timestamptz,
  -- Who it started with: the turns nobody asked for (a nudge) answer as them.
  started_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.space_interviews enable row level security;

create policy "members read their space's interview"
  on public.space_interviews for select to authenticated
  using (public.is_member(org_id));

-- No insert, update or delete policy: only the engine writes, with the service role.
revoke insert, update, delete, truncate on public.space_interviews from anon, authenticated;

/**
 * Marks topics answered, in one statement (no lost update between two turns), and returns the row
 * (none for a space with no interview).
 * The engine only: it checks the keys against the space's topics first.
 */
create function public.interview_cover(target_org uuid, topics text[])
returns setof public.space_interviews
language sql
security invoker
set search_path = ''
as $$
  update public.space_interviews
     set covered = array(select distinct t from unnest(covered || topics) t order by t),
         updated_at = now()
   where org_id = target_org
  returning *;
$$;

revoke execute on function public.interview_cover(uuid, text[]) from public, anon, authenticated;
grant execute on function public.interview_cover(uuid, text[]) to service_role;
