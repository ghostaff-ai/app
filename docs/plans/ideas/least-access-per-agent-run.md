# Each agent's run gets only the access that agent needs

**Priority:** medium — a stranger's words reach more agents every month, and today one run can reach more than its task needs
**Gate:** decision:should an agent get the organisation's Google account only when its settings say so?
**Next:** list which of Órdago's agents really use the organisation's Google account in a run, from their transcripts

**Goal:** text written by an outsider (a mail, a player's report, a comment) can never lead an agent to use access its task did not need.

**Context.** Found on 2026-12-16 while building «Comunidad», which reads players' reports ([ordago-notices-off-telegram.md](../ongoing/ordago-notices-off-telegram.md)). It was kept safe by giving it only Read, Glob and Grep. The other agents are not held the same way:

- **The organisation's Google token is handed to every run** (`googleToken` in `apps/engine/src/runner.ts`), whatever the agent does. An agent with Bash can use it.
- **An agent that can write the record can write a decision's `respuesta`**, which is meant to be a person's answer.

## Approach

1. The Google account becomes something an agent has or has not, set with its other tools and off for a new agent. Existing agents keep it until the list in `Next` says who needs it.
2. The record's sync refuses an agent's commit that fills in or changes a `respuesta`; only an answer given by a person in the app writes it.

## Open questions

- Does any agent write a `respuesta` legitimately today, such as when a person answers in its chat?
- Should an agent woken from outside (`origin: event`) lose access for that run only, even when it has it for its routines?
