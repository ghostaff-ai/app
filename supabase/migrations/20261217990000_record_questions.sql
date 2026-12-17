-- The answers that cite the record («Pregunta», docs/plans/ongoing/agent-memory.md decision 17): each reply of an
-- agent to a person that called `citar_fuentes` (apps/engine/src/recordSources.ts), with the files it came from and
-- what the record didn't hold. The main agent's list of what it doesn't know yet (decision 18) reads them later.
--
-- Ids and paths only: what was asked and answered stays in `messages`, and goes with them when they are deleted.
-- The engine's bookkeeping, written with the service role: nobody in the app reads or writes it yet, so a member
-- of a private conversation's organisation learns nothing of it from here.

create table public.record_questions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  agent_id uuid not null,
  -- The agent's reply that cited; one row per reply.
  reply_id uuid not null unique references public.messages (id) on delete cascade,
  -- The person's message it answered.
  asked_id uuid references public.messages (id) on delete cascade,
  asked_by uuid references auth.users (id) on delete set null,
  sources text[] not null default '{}' check (cardinality(sources) <= 8),
  missing text check (missing is null or length(missing) between 1 and 300),
  created_at timestamptz not null default now(),
  foreign key (agent_id, org_id) references public.agents (id, org_id) on delete cascade,
  constraint record_questions_says_something check (cardinality(sources) > 0 or missing is not null)
);

create index record_questions_org_time on public.record_questions (org_id, created_at desc);
create index record_questions_unanswered on public.record_questions (org_id, created_at desc) where missing is not null;
create index record_questions_agent on public.record_questions (agent_id);
create index record_questions_asked on public.record_questions (asked_id);
create index record_questions_asked_by on public.record_questions (asked_by);

alter table public.record_questions enable row level security;
revoke all on public.record_questions from anon, authenticated;
