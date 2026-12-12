# Each agent's sheet: who it answers to, when it works, and Dirección looking after the team

**Priority:** high — Álvaro (2026-12-12): an agent's reports reach whoever happened to open its chat, not whoever looks after it; a non-expert user needs Ghostaff to propose how the team is shaped
**Gate:** none
**Next:** slice 1 is on `develop` (who an agent answers to, the sheet); on the beta set Órdago's agents as in «Órdago's people» below; then slice 2

Álvaro asked (2026-12-12) for an overview of the agents, how granular they should be and how much people use them, then for a screen per agent with all its settings, one person it reports to, configurable timetables, and Dirección proposing changes to the team on its own. «Please go ahead with everything you said.»

## What the overview found (beta, 22 Nov – 12 Dec)

- Órdago's agents report to a person only in a file of its record (`agentes/departamentos.yaml`, `responsable`); Ghostaff had no such setting. A finished agent message notified whoever follows its chat (`follows_thread`): Álvaro, responsible for Finanzas, never opened its chat, so its questions never reached him.
- In December people started 6 of 194 runs; the rest were timetables and spare credit. 31 of 33 failed runs were the Claude account, not the agents.
- Órdago's Releaser ran for a day on the legacy engine (`ghostaff-ai/agents`) without existing in Ghostaff at all: nobody had imported it (`org add-agents`). Imported on 2026-12-12 as its job, in Producto. Slice 4 makes that impossible to miss again.

## Decisions (Álvaro, 2026-12-12: «go», all the picks)

1. **One person per agent** («Responde ante»), never two: with two, each assumes the other has it. Anyone else with access still reads and answers its chat.
2. **Being that person means getting everything the agent says in its chat** (its reports, questions and failures) without having to open it; their own notification switches still hold.
3. **By default, whoever creates the agent**; an existing agent got whoever created it if still a member, else the organisation's first owner. Only an owner changes it, to a member who may see the agent; Dirección proposes it (rule 6).
4. **Timetables in plain choices**: several times a day, daily, some days of the week, monthly; Dirección warns when one would eat the Claude subscription.
5. **Dirección reviews the team**: a short daily check (failures, idle agents, questions waiting too long) and a weekly look at whether to add, merge, remove or give more work to an agent. Both are its timetables, so both can be changed.
6. **At most two proposals a week**, each with its evidence and an «Aprobar»; silent when there is nothing; a proposal said no to is not repeated unless something changed.

7. **One screen about an agent, opened by tapping its chat's header** (Álvaro, 2026-12-12: «you click and you see the chat directly. But if you touch on the header, there [...] you see all of this information»; «Su mesa, I never understood what is it about»). The sheet takes in the chat's info (who is in it and how each takes part, its files) and replaces «Info. del chat» for an agent; General keeps its own. The switch «Su mesa | Chat», the gear and the goal's strip over the chat are gone (the goal is on the agent's card in Equipo). What the desk showed is «Metas y datos», a row of the sheet on a phone; on a desktop it stays beside the chat and the header opens the sheet. An agent's ghost beside its message opens its chat, or its sheet in its own chat. The app no longer says «mesa». It changes sede-and-trays.md, decision 2.

How granular agents should be (Álvaro's question, answered the same day; Dirección's weekly look applies it): a task goes to an existing agent unless (a) it reads strangers' text (mail, comments, the web) and the other agent holds private data or acts outside, (b) it answers for a different result, usually to a different person, or (c) its craft and instructions would get in the other's way. Merge when two read the same sources for the same people, or when nobody can say in one sentence which one to ask.

## Órdago's people

From `agentes/departamentos.yaml`: Jaime — Dirección, Correo, Producto, Comercial, Orgánico, SEO, Secretaría; Álvaro — Finanzas, Legal, Productor, La Mesa, Desarrollo, Releaser. Ghostaff: Desarrollo Álvaro, Dirección Jaime. Set on the beta with `set_agent_reports_to`'s rule (`scripts/db-admin.sh`) once slice 1's migration is there.

## Slices

1. **Who it answers to, and the sheet** (this plan's first PR). `agents.reports_to` with a default trigger, `set_agent_reports_to` (owners; a member who may see the agent), `set_agent_access` refusing to hide an agent from its person, `messages_notify` telling that person; pgTAP `agent_reports_to.test.sql`. `settings_agent_reports_to` for the main agent; `settings_read` says it. The agent's sheet (behind a gear until decision 7): Responde ante, Cuándo trabaja (its own timetable in words, `describeSchedule`, and its scheduled tasks), Quién lo ve, Herramientas, Qué decide solo (how much it decides alone per tray and class of decision, `autonomia/[id]`, [approvals-and-autonomy.md](approvals-and-autonomy.md) PR 2), Cómo trabaja, each with its value; «Responde ante» opens `responsable/[id]`.
1b. **Whose agents tell you what they say** (Álvaro, 2026-12-12). By default only the agents that answer to you; any other you switch on yourself, and yours you may switch off: «Avisarme» on the sheet, with a switch right there, and the same switch in the agent's Notificaciones. Opening or writing in an agent's chat no longer signs you up: an agent's message reaches whoever follows it (`push_follows`, else `reports_to`, through `follows_agent`), whoever asked what it answers (`reply_to`), and whoever it @mentions. A draft's conversation still tells its builders by `follows_thread`. `set_agent_follow` is the person's own; Secretaría proposes it with `settings_notifications`' `hear`. pgTAP `agent_push_follow.test.sql`.
2. **Timetables a person and Dirección change.** The agent's own timetable stops being only its definition's: `set_agent_schedule` from the same fields as routines (plus «every N hours between H1 and H2», which Órdago's Desarrollo and Releaser need), a `settings_agent_schedule` tool, the line in the sheet opening it. The cron stays derived, never typed. Open while building: whether the agent's own timetable simply becomes a routine with the agent's whole task as its instruction.
3. **Dirección looks after the team.** Two timetables of the main agent in every organisation, daily and weekly, whose turn reads every agent's runs, failures, decisions waiting and who it answers to, and proposes with the settings tools; its cards go to the owners' Decisiones (agent-settings.md decision 8, not built yet, comes first). Takes in the idea of a nightly health check (formerly `ideas/agent-health-check.md`), whose «who and where» this answers: Dirección, a card. Needs proposal memory (what was said no to) in the database, kept by the engine as `ways_in` does, not by the prompt.
4. **No invisible agents.** An agent of the legacy engine without its row in Ghostaff: the legacy job refuses to start (`ghostaff-ai/agents` `arranque/`), or Dirección's daily check names it.
