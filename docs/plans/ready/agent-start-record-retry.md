# A new agent's instructions reach the record even when the first write fails

**Priority:** medium — debt found while building agent-builder slice 2 (PR #207, 2026-12-09): a failed write leaves an agent that started without its instructions in the record
**Gate:** none
**Next:** verify on develop where `POST /agent-drafts/:id/start` writes the new agent's instructions to the record, then make that write retried and idempotent

When an owner starts an agent from a draft, the engine creates the agent and then writes its
instructions into the organisation's record. If that record write fails after the start, nothing
retries it: the agent exists, but its instructions are not in the record. The repo's rule is an
explicit error over a silent fallback, so the fix is a retry that surfaces a lasting failure, for
example as part of the record sync's queue, rather than a swallowed error.
