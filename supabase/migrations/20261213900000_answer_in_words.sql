-- A decision can be answered with the person's own words (Álvaro, 2026-12-13): `nota`, neither yes nor no, the
-- words its note. The record writes it as `respuesta.decision: nota` (ordago-app/business por-decidir/README.md,
-- «Responder con palabras»); the agent is woken with them like any answer, and it never counts as a plain OK in
-- autonomy_streaks (its `plain` is `answer = 'ok'`).
--
-- - decisions.answer, answers.answer: also `nota`.
-- - answer_decision: as 20261212700000_answers_record.sql's, taking `nota` with a note, no option and no signed text.
--   Same signature, so the apps installed today keep calling it as they do.

alter table public.decisions drop constraint decisions_answer_check;
alter table public.decisions add constraint decisions_answer_check check (answer in ('ok', 'no', 'nota'));
alter table public.answers drop constraint answers_answer_check;
alter table public.answers add constraint answers_answer_check check (answer in ('ok', 'no', 'nota'));

/** As 20261212700000_answers_record.sql's, also taking `nota`: the person's words, given as the note. */
create or replace function public.answer_decision(
  decision_id uuid,
  answer text default null,
  note text default null,
  signed_text text default null,
  option_id text default null
)
returns public.decisions
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.decisions;
  signer text;
  chosen_answer text := answer;
  chosen_option text := nullif(trim(option_id), '');
begin
  select * into d from public.decisions where id = decision_id for update;
  if not found or not public.is_member(d.org_id) then
    -- Same error either way: a non-member learns nothing about the row.
    raise exception 'decision not found' using errcode = 'P0002';
  end if;

  if chosen_answer = 'nota' then
    if chosen_option is not null then
      raise exception 'an answer in words chooses no option' using errcode = '22023';
    end if;
    if nullif(trim(note), '') is null then
      raise exception 'an answer in words carries them' using errcode = '22023';
    end if;
    if nullif(trim(signed_text), '') is not null then
      raise exception 'an answer in words signs no rule' using errcode = '22023';
    end if;
  elsif chosen_option is not null then
    if not exists (select 1 from jsonb_array_elements(d.options) o where o->>'id' = chosen_option) then
      raise exception 'not one of the options' using errcode = '22023';
    end if;
    chosen_answer := case when chosen_option = d.recommended_option then 'ok' else 'no' end;
    if answer is not null and answer <> chosen_answer then
      raise exception 'ok is the recommended option, no any other' using errcode = '22023';
    end if;
  elsif jsonb_array_length(d.options) > 0 and chosen_answer = 'ok' then
    chosen_option := d.recommended_option;
  end if;

  if chosen_answer is null or chosen_answer not in ('ok', 'no', 'nota') then
    raise exception 'answer must be ok, no or nota' using errcode = '22023';
  end if;
  if d.closed_at is not null then
    raise exception 'decision is closed' using errcode = '22023';
  end if;
  if d.answer is not null then
    raise exception 'decision already answered' using errcode = '22023';
  end if;

  if length(coalesce(note, '')) > 2000 or length(coalesce(signed_text, '')) > 2000 then
    raise exception 'note too long' using errcode = '22001';
  end if;
  if nullif(trim(signed_text), '') is not null and d.kind <> 'regla' then
    raise exception 'only a rule carries signed text' using errcode = '22023';
  end if;
  if d.kind = 'regla' and chosen_answer = 'ok' and nullif(trim(signed_text), '') is null then
    raise exception 'a rule is signed with its text' using errcode = '22023';
  end if;

  select m.display_name into signer
  from public.memberships m
  where m.org_id = d.org_id and m.user_id = auth.uid();

  update public.decisions set
    answer = chosen_answer,
    answer_option = chosen_option,
    answered_by = auth.uid(),
    answered_by_name = signer,
    answered_at = now(),
    answer_note = nullif(trim(note), ''),
    answer_text = case when chosen_answer = 'ok' then nullif(trim(signed_text), '') end,
    answer_source = 'app',
    written_back_at = null
  where id = decision_id
  returning * into d;

  insert into public.answers (org_id, agent_id, source, decision_id, record_id, action, answer, note, answer_text, answered_by, answered_by_name, answered_at)
  values (d.org_id, d.agent_id, 'decision', d.id, d.record_id, coalesce(d.answer_option, d.answer), d.answer, d.answer_note, d.answer_text,
          d.answered_by, d.answered_by_name, d.answered_at);

  return d;
end;
$$;
