# Each agent's run gets only the access that agent needs

**Priority:** medium — a stranger's words reach more agents every month, and today one run can reach more than its task needs
**Gate:** none
**Next:** list which of Órdago's agents really use Google Cloud in a run, from their transcripts, and turn it off for the others

**Goal:** text written by an outsider (a mail, a player's report, a comment) can never lead an agent to use access its task did not need.

**Context.** Found on 2026-12-16 while building «Comunidad», which reads players' reports ([ordago-notices-off-telegram.md](ordago-notices-off-telegram.md)). It was kept safe by giving it only Read, Glob and Grep. The other agents are not held the same way:

- **The organisation's Google token was handed to every run**, whatever the agent does. An agent with Bash can use it. Steps 1 and 2 let an owner change that; the agents that existed keep it until someone does.
- **An agent that can write the record can write a decision's `respuesta`**, which is meant to be a person's answer.

## Approach

Álvaro asked for more granular access on 2026-12-16, when giving Finanzas the billing data gave it to every agent: they share one account.

1. [x] **On or off, per agent** (built 2026-12-16, `agents.google_access`; [architecture.md](../../architecture.md#a-customers-google-cloud)). The Google account becomes something an agent has or has not, set with its other tools and off for a new agent. Existing agents keep it until the list in `Next` says who needs it. In Órdago, the instructions of Correo and Legal mention neither `gcloud` nor BigQuery, and Correo reads strangers' mail.
2. [x] **An account of its own, only for the agent that needs one** (built with step 1). Step 1 doesn't separate two agents that both use Google: what one is granted, the other can read. An agent can then get its own service account, and the customer grants that one. Made on request, never one per agent by default: the tenants project holds 100 accounts (architecture.md rejected one per agent for that quota). The first case is Finanzas and the billing data, whose grant then moves from the organisation's account to its own: still to do, with Álvaro's yes, since Finanzas also needs its other grants on the new account.
3. [ ] The record's sync refuses an agent's commit that fills in or changes a `respuesta`; only an answer given by a person in the app writes it.

## Open questions

- Does any agent write a `respuesta` legitimately today, such as when a person answers in its chat?
- Should an agent woken from outside (`origin: event`) lose access for that run only, even when it has it for its routines?
