-- More blocks on an agent's photo (docs/plans/ongoing/sede-and-trays.md, PR 4): bars, a table and
-- cohorts, beside the five kinds it had. The apps built before 2026-12-09 draw `blocks` and
-- `proposal` without checking their kind and would crash on a new one, so those two columns now
-- keep, for them, every block of a new kind as a list that names it (photoForOlderApps,
-- packages/shared/src/photo.ts). The whole photo, as the app draws it from now on, goes in the two
-- columns below. `blocks` and `proposal` go once no supported build reads them, after
-- `ask_about_proposal` and the engine's markProposalOrigin, which find a proposal by
-- `proposal->>'title'`, move to `drawn_proposal`. Who reads the row (whoever may see the agent)
-- and who writes it (only the engine) don't change.

alter table public.agent_photos
  add column drawn_blocks jsonb not null default '[]'::jsonb
    check (jsonb_typeof(drawn_blocks) = 'array' and jsonb_array_length(drawn_blocks) <= 12),
  add column drawn_proposal jsonb check (drawn_proposal is null or jsonb_typeof(drawn_proposal) = 'object');

-- Every photo written so far has only the first five kinds: what older apps read is the whole photo.
update public.agent_photos set drawn_blocks = blocks, drawn_proposal = proposal;

-- Decisiones looks for the organisation's proposals on every visit, now in this column.
create index agent_photos_drawn_proposals on public.agent_photos (org_id) where drawn_proposal is not null;

-- In the minutes between this migration and the new engine going live, the engine still running
-- writes only `blocks` and `proposal`; this keeps the whole photo in step with them then. The new
-- engine writes all four, and the old two always follow the new two (photoForOlderApps), so after
-- that it changes nothing. It goes with `blocks` and `proposal`.
create function public.agent_photos_keep_drawn() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.drawn_blocks = '[]'::jsonb and new.drawn_proposal is null then
      new.drawn_blocks := new.blocks;
      new.drawn_proposal := new.proposal;
    end if;
  elsif new.drawn_blocks is not distinct from old.drawn_blocks and new.drawn_proposal is not distinct from old.drawn_proposal
    and (new.blocks is distinct from old.blocks or new.proposal is distinct from old.proposal) then
    new.drawn_blocks := new.blocks;
    new.drawn_proposal := new.proposal;
  end if;
  return new;
end $$;

revoke execute on function public.agent_photos_keep_drawn() from public, anon, authenticated;

create trigger agent_photos_keep_drawn before insert or update on public.agent_photos
  for each row execute function public.agent_photos_keep_drawn();
