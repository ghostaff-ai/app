-- What a decision shows besides its few words (docs/plans/ongoing/card-media.md), and what an agent has to
-- fix in the ones it wrote.

-- The videos and pictures to see before answering (por-decidir `medios`), as the app plays them, and the whole
-- explanation under the first view (`detalle`). Added only, read under the row's own policy.
alter table public.decisions
  add column media jsonb
    constraint decisions_media_list check (media is null or jsonb_typeof(media) = 'array'),
  add column detail text;

comment on column public.decisions.media is 'What to watch or look at (por-decidir `medios`), as the app plays it; null when none.';
comment on column public.decisions.detail is 'The whole explanation (por-decidir `detalle`), shown under the first view; null when none.';

-- What the sync found wrong in an agent's open decisions: a file nobody sees because it can't be read, or one
-- that breaks the writing guide. The agent's next run is told. Only the engine reads or writes it: a reason
-- may quote a decision a member doesn't see.
create table public.decision_problems (
  org_id uuid not null,
  record_id text not null check (record_id ~ '^[a-z0-9][a-z0-9-]*$'),
  agent_id uuid not null,
  reason text not null check (length(reason) between 1 and 500),
  primary key (org_id, record_id),
  -- Always of an agent of the same organisation.
  foreign key (agent_id, org_id) references public.agents (id, org_id) on delete cascade
);

create index decision_problems_agent on public.decision_problems (agent_id);

alter table public.decision_problems enable row level security;
revoke all on public.decision_problems from anon, authenticated;
