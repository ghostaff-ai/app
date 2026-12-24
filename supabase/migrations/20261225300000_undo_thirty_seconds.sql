-- An answer can be taken back for 30 seconds (founder, 2026-12-24), and its agent goes on right after, instead of either
-- waiting for the engine's next round. No sync hands an answer over before (packages/shared,
-- UNDO_SECONDS, which a test holds to this figure).

create or replace function public.unanswer_decision(decision_id uuid)
returns public.decisions
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.decisions;
  given timestamptz;
begin
  select * into d from public.decisions where id = decision_id for update;
  if not found or not public.sees_decision(d, auth.uid()) then
    raise exception 'decision not found' using errcode = 'P0002';
  end if;
  if d.answer is null then
    raise exception 'decision not answered' using errcode = '22023';
  end if;
  if d.answer_source <> 'app' or d.written_back_at is not null or d.closed_at is not null then
    raise exception 'the agent already has the answer' using errcode = '22023';
  end if;
  if d.answered_by is distinct from auth.uid() then
    raise exception 'only who answered can take it back' using errcode = '42501';
  end if;
  if d.answered_at <= now() - interval '30 seconds' then
    raise exception 'the agent already has the answer' using errcode = '22023';
  end if;
  given := d.answered_at;

  update public.decisions set
    answer = null,
    answer_option = null,
    answered_by = null,
    answered_by_name = null,
    answered_at = null,
    answer_note = null,
    answer_text = null,
    answer_source = null
  where id = decision_id
  returning * into d;

  update public.answers a set undone_at = now()
  where a.source = 'decision' and a.decision_id = d.id and a.answered_at = given and a.undone_at is null;

  return d;
end;
$$;
