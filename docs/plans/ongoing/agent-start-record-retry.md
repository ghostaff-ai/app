# A new agent's instructions reach the record even when the first write fails

**Priority:** medium — debt found while building agent-builder slice 2 (PR #207, 2026-12-09): a failed write leaves an agent that started without its instructions in the record
**Gate:** none
**Next:** once deployed, check on beta that no agent keeps `task_unwritten` true for more than a tick or two (`select slug from agents where task_unwritten`); then retire this plan

When an owner starts an agent from a draft, the engine creates the agent and then writes its
instructions into the organisation's record. If that record write fails after the start, nothing
retries it: the agent exists, but its instructions are not in the record. The repo's rule is an
explicit error over a silent fallback, so the fix is a retry that surfaces a lasting failure, for
example as part of the record sync's queue, rather than a swallowed error.

## Done (2026-12-23, agente desarrollo de Ghostaff)

`start_agent_draft` marks the new agent's instructions as owed to the record (`agents.task_unwritten`,
migration `20261223400000`). The sync's `projectInstructions` writes `agentes/<slug>/AGENTS.md` for an
owed agent until the record holds the row's text (over the file of a deleted agent of the same slug),
in the same write-back commit as the answers (a moved record waits for the next tick), and reading the
file back into `agents.task` clears the mark, normally on the first tick after the start. Only a start
sets it, so a file a person removes after that tick is never put back. An organisation without a record yet gets the file once
it has one. A lasting failure shows as the organisation's sync error, every tick.
