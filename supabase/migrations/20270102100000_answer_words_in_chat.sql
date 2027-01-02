-- The words a person answers a decision with are also their message in the agent's chat (docs/decisions/decision-in-chat.md,
-- decision 4; Álvaro, 2027-01-02): alone (`nota`) or beside the option chosen. Posted with the answer and taken back with
-- it, in one transaction. The message quotes the decision, marked `answer`: the answer already wakes the agent, so the
-- engine never answers the message too (waitingRuns).

-- No foreign key: an agent's chat and its decisions' agent go in one statement (delete_agent), where a second key to
-- messages is checked between the two and refuses the deletion. An id whose message is gone is only never found.
alter table public.decisions add column answer_message uuid;
comment on column public.decisions.answer_message is 'The message its answer''s words were posted as (post_answer_words); it may be gone.';

/**
 * Posts the words of the answer just given to a decision, as the signed-in person, in the chat it was asked in, else its agent's
 * own. Null, and the answer stands alone, when no agent asked or the person may not write there.
 */
create function public.post_answer_words(target_decision uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.decisions;
  chat uuid;
  chose text;
  msg public.messages;
begin
  select * into d from public.decisions x where x.id = target_decision;
  select m.thread_id into chat from public.messages m where m.id = d.origin_message;
  if chat is null and d.agent_id is not null and public.agent_level(d.agent_id) = 'talk' then
    chat := public.agent_chat(d.agent_id);
  end if;
  if chat is null or public.thread_level(chat) is distinct from 'talk' then
    return null;
  end if;

  chose := case
    when d.answer = 'nota' then null
    when d.answer_option is not null then (select o->>'text' from jsonb_array_elements(d.options) o where o->>'id' = d.answer_option)
    when d.answer = 'no' then 'No'
    when d.to_do then 'Hecho'
    when d.kind = 'regla' then 'Regla firmada'
    else coalesce(nullif(trim(d.recommendation), ''), 'Sí')
  end;

  insert into public.messages (thread_id, org_id, author_kind, author_user, author_name, passed_on, parts)
  values (
    chat, d.org_id, 'person', d.answered_by, d.answered_by_name, false,
    jsonb_build_array(
      jsonb_strip_nulls(jsonb_build_object('type', 'decision_quote', 'decisionId', d.id, 'question', d.question, 'answer', true, 'chose', chose)),
      jsonb_build_object('type', 'text', 'text', d.answer_note)))
  returning * into msg;
  update public.threads set last_message_at = msg.created_at where id = chat;
  return msg.id;
end;
$$;

revoke execute on function public.post_answer_words(uuid) from public, anon, authenticated;

-- As before (20261223890000_decision_access.sql), and its words are posted.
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
  if not found or not public.sees_decision(d, auth.uid()) then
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

  if d.answer_note is not null then
    update public.decisions set answer_message = public.post_answer_words(d.id) where id = d.id returning * into d;
  end if;
  return d;
end;
$$;

-- As before (20261225300000_undo_thirty_seconds.sql), and its words leave the chat.
create or replace function public.unanswer_decision(decision_id uuid)
returns public.decisions
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.decisions;
  given timestamptz;
  said uuid;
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
  said := d.answer_message;

  update public.decisions set
    answer = null,
    answer_option = null,
    answered_by = null,
    answered_by_name = null,
    answered_at = null,
    answer_note = null,
    answer_text = null,
    answer_source = null,
    answer_message = null
  where id = decision_id
  returning * into d;

  update public.answers a set undone_at = now()
  where a.source = 'decision' and a.decision_id = d.id and a.answered_at = given and a.undone_at is null;

  -- Kept without its words, so that the chats open now hear of it (Realtime tells them of a change, not of a deletion).
  update public.messages m set
    parts = jsonb_build_array(jsonb_build_object('type', 'decision_quote', 'decisionId', d.id, 'question', d.question, 'answer', true, 'undone', true)),
    deleted_at = coalesce(m.deleted_at, now())
  where m.id = said;

  return d;
end;
$$;

-- As before (20261223600000_member_leaves.sql), but an answer's words stay as the agent was given them.
create or replace function public.edit_message(target_message uuid, body text)
returns public.messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.messages;
  clean text := trim(body);
begin
  select * into m from public.messages x where x.id = target_message;
  if not found or m.author_kind <> 'person' or m.author_user is distinct from auth.uid() or m.deleted_at is not null
     or public.thread_level(m.thread_id) = 'none' then
    raise exception 'message not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from jsonb_array_elements(m.parts) p where p->>'type' = 'voice') then
    raise exception 'a voice note cannot be edited' using errcode = '22023';
  end if;
  if m.parts @> '[{"type": "decision_quote", "answer": true}]'::jsonb then
    raise exception 'the words of an answer cannot be edited' using errcode = '22023';
  end if;
  if m.created_at < now() - interval '15 minutes' then
    raise exception 'too late to edit' using errcode = '22023';
  end if;
  if nullif(clean, '') is null or length(clean) > 8000 then
    raise exception 'a message of up to 8000 characters is required' using errcode = '22023';
  end if;
  update public.messages x
  set parts = coalesce((select jsonb_agg(p) from jsonb_array_elements(x.parts) p where p->>'type' <> 'text'), '[]'::jsonb)
              || jsonb_build_array(jsonb_build_object('type', 'text', 'text', clean)),
      edited_at = now()
  where x.id = m.id
  returning * into m;
  return m;
end;
$$;

-- As before (20261225100000_fast_reads.sql), passing over the words of an answer taken back.
create or replace function public.my_threads(target_org uuid, target_agent uuid default null)
returns table (id uuid, kind text, agent_id uuid, title text, created_at timestamptz, last_message_at timestamptz,
               last_author text, last_text text, last_voice_ms integer, unread boolean)
language sql
stable
set search_path = ''
as $$
  select t.id, t.kind, t.agent_id, t.title, t.created_at, t.last_message_at,
         lm.author_name, lm.text, lm.voice_ms,
         coalesce(news.author_user is distinct from auth.uid()
                  and coalesce(news.finished_at, news.created_at) > coalesce(r.read_at, '-infinity'), false)
  from public.threads t
  left join public.thread_reads r on r.thread_id = t.id and r.user_id = auth.uid()
  left join lateral (
    select m.author_name,
           (select string_agg(p->>'text', ' ') from jsonb_array_elements(m.parts) p where p->>'type' = 'text') as text,
           (select round((p->>'durationMs')::numeric)::integer from jsonb_array_elements(m.parts) p
            where p->>'type' = 'voice' and jsonb_typeof(p->'durationMs') = 'number' limit 1) as voice_ms
    from public.messages m
    where m.thread_id = t.id
      and (m.deleted_at is null or not m.parts @> '[{"undone": true}]'::jsonb)
    order by m.created_at desc
    limit 1
  ) lm on true
  left join lateral (
    select m.author_user, m.created_at, m.finished_at
    from public.messages m
    where m.thread_id = t.id and m.import_key is null
      and (m.deleted_at is null or not m.parts @> '[{"undone": true}]'::jsonb)
    order by m.created_at desc
    limit 1
  ) news on true
  where t.org_id = target_org and t.kind <> 'draft' and (target_agent is null or t.agent_id = target_agent)
  order by t.last_message_at desc
  limit 200;
$$;
