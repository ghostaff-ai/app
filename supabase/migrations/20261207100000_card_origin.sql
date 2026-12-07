-- Where a card started (docs/plans/ongoing/card-screen.md, PR 4): the chat message
-- in which an agent asked a decision, or proposed a block for its photo, so the
-- card's screen can show the conversation around it («Cómo surgió») and open the
-- chat there («Ver en el chat»). Only the engine writes them, with the service
-- role; a card from the record or a run has none. Reading them gives nothing
-- away: the message itself is read through its own policy, which a person who
-- doesn't see that conversation fails.

alter table public.decisions
  add column origin_message uuid references public.messages (id) on delete set null;

-- The proposal a message is the origin of, by its title: a proposal written later,
-- without a chat (a run), doesn't take the last one's origin.
alter table public.agent_photos
  add column proposal_origin_message uuid references public.messages (id) on delete set null,
  add column proposal_origin_title text;
