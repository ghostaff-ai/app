-- The trial of an agent being created (docs/plans/ongoing/agent-builder.md, slice 3): «Probar» on
-- «Nuevo agente» asks the engine to run the draft once, as if it had started, with only the tools
-- that read, and to say what it would have done today. The engine keeps that answer in the draft,
-- as the owner who pressed «Probar», and the card shows it. Nothing else changes: the draft stays
-- open, and a later trial replaces the earlier one.

/** Keeps a trial's answer in the draft; the engine calls it as the owner who asked for the trial. */
create function public.set_agent_draft_trial(target_draft uuid, trial_text text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.agent_drafts;
begin
  d := public.open_draft_for_owner(target_draft);
  if trial_text is null or length(btrim(trial_text)) = 0 or length(trial_text) > 20000 then
    raise exception 'a trial needs its answer, up to 20000 characters' using errcode = '22023';
  end if;
  update public.agent_drafts
    set trial = jsonb_build_object('text', btrim(trial_text), 'ran_at', now()), updated_at = now()
    where id = d.id;
end;
$$;

revoke execute on function public.set_agent_draft_trial(uuid, text) from public, anon;
grant execute on function public.set_agent_draft_trial(uuid, text) to authenticated;
