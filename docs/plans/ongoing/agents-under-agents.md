# Agents under agents, and an Equipo that shows yours

**Priority:** high — Álvaro (2026-12-17): «to me, they feel this is important to do»; Correo is an agent he doesn't want to follow
**Gate:** none
**Next:** summing `team_filtered` into the usage export's daily rollup once there is a week of it; then retire this plan (the rationale to `docs/decisions/`)

Álvaro, 2026-12-17: «right now each Ghostaff needs to report to a person in the team. What does it mean to report to that person exactly? [...] they can also connect the Ghostaffs between themselves, so one Ghostaff reports to another one [...] Correo is not a Ghostaff that I'm too interested into knowing that much». On Equipo: «something like C, but with the filters below the General chat [...] in the style of Órdago match registry. One click you can select only yours vs all and also filter by some other states that we learn are important. I don't want to see the agents that are under the agents that report to me in the main view. Only if [I] open that agent I can see the ones that are subordinated». And the worry it raised: «why Correo should be an agent on itself instead of just a skill of the Dirección agent [...] we may start to segregate the different tasks that could be performed by a single agent into multiple agents».

The drawn versions and the one picked: [Equipo: tus agentes primero](https://claude.ai/artifact/8xoYuFF3AjYNMBgotobit9) (second row).

## What «Responde ante» means today

From [agent-sheet.md](agent-sheet.md), decisions 1–3 (`agents.reports_to`, `20261212300000_agent_reports_to.sql`): that person hears everything the agent needs from a person without opening its chat (`follows_agent`), the agent can't be hidden from them (`set_agent_access`), it is theirs in Dirección's team review, and only an owner changes it. It decides nothing about who answers its decisions or approves its actions.

## What the decisions say (beta, 22 Nov – 16 Dec)

The question was whether an agent above another could answer its decisions. Of 85 decisions, 68 (80 %) were answered as the agent recommended, with no words. In Órdago (23) people went against the agent 8 times, every one about taste or strategy (which series Orgánico makes, how to learn why players don't join, who redoes a release); `high_stakes` marked 2 of those 8. About 7 needed a person's hands or access (a phone test, a merge, Jaime writing to a club). About 6 a boss agent could have taken, all approved as recommended: one tap a week. Jaime's personal space (62) is approvals to send things in his name. So decisions stay with a person; the boss agent's worth is sorting, context and noticing.

## Decisions (Álvaro, 2026-12-17: «go», all the picks)

1. **An agent answers to a person or to an agent** («Responde ante»). An agent under another is its **helper** (ayudante).
2. **Its boss handles what it says.** When a helper needs someone (`te_necesita`), its boss is woken in the helper's chat, where anyone can read it, answers what it can, and brings to its own person only what needs a person. The rounds between the two stop after a few.
3. **Decisions and approvals still go to a person**: the one at the top of the chain. The boss may add its view to them, never answer them. Later, an owner may let the boss decide one kind alone, through «Qué decide solo» ([approvals-and-autonomy](../../decisions/approvals-and-autonomy.md)), not a new mechanism.
4. **The person behind a helper is its boss's person**, worked out, not stored twice. Every chain ends in a person.
5. **Guards in the database**: no loops (an agent can't end up above its own boss); the third failure in a row still tells the organisation's owners directly (`agent_runs_fail_streak`), skipping the boss.
6. **Who changes it**: owners, as today; the main agent proposes it (rule 6, `settings_agent_reports_to`).
7. **When a task gets its own agent** amends the granularity rule of agent-sheet.md (the same paragraph, rewritten there): a different timetable is no reason, since one agent holds several scheduled tasks; a split made for safety or for another result sits under the agent it serves, so people see one agent, not two. Whoever creates an agent (the builder, the main agent) proposes a skill on an existing agent first, and a new agent only with one of the rule's reasons; Dirección's monthly look at the team's shape (decision 12) proposes merges.
8. **Equipo is version C with filters** (the canvas's second row): General, then a row of filters in the style of Órdago's match registry (`RegistryFilters.tsx`: pills that fill the row, the chosen one in the accent's tint with an accent border, then a filter button with how many are on). The pills: **Míos** (on by default; one tap shows everyone's), **Te esperan**, **Trabajando**. The button opens a sheet: De quién (Míos, each other person), Cómo están (Te esperan, Trabajando, Con novedades, Con fallos, Sin nada esta semana), Área. The filters are the person's own and kept between visits.
9. **Helpers never show in Equipo's list**, with any filter. A helper's question that waits for you shows on its boss's card («Releaser te espera: …»), and its decision is in Decisiones as today.
10. **An agent's helpers are on its sheet** (the screen its chat's header opens, agent-sheet.md decision 7): «A su cargo», each opening its own chat, and «Poner a alguien a su cargo». On a desktop the sidebar's Equipo tree nests them the same way.
11. **Which states earn a pill is learned**: the app counts which filters people use (`packages/shared/src/usage.ts`), and the pills follow that count, as Órdago's registry ranks its quick chips.

12. **Dirección keeps the team's shape** (Álvaro, 2026-12-17: «this task that we have done right now should be a task of Dirección [...] from time to time analyzing the organigrama [...] proposing new connections [...] or new definitions for the agents»). A third duty beside the daily and weekly reviews, `team_shape`, monthly and changeable like them: it reads what this plan's audit read (each agent's description and instructions, its keys, accounts and tools, its timetables, whom it answers to, its runs and what they left, its decisions and how often people went against it) and applies the granularity rule. It proposes, each with its evidence and an «Aprobar»: who answers to whom (a helper under an agent), a merge into a skill, a split, a removal, or a rewritten description or instructions. It shares the weekly review's cap of proposals and never repeats one said no to. What a setting can do goes through the settings tools (rule 6); the rest, a merge or a new definition, is a decision for an owner with the team drawn as it is and as it would be.

## Órdago's team under the rule (both founders said yes, 2026-12-17)

Read from the definitions (`ghostaff-ai/agents/proyectos/ordago/agentes/*.yaml`) and the runs since 17 Nov. Jaime approved his on 2026-12-17; Secretaría and Releaser (prueba) were removed from the beta that day.

| Agent | Proposal | Why |
|---|---|---|
| Dirección, Producto, Comercial, Orgánico, Productor, Desarrollo, Finanzas, Legal | Stay, answering to their person | Each answers for a result of its own |
| Correo | Helper of Dirección | Reads strangers' mail with the mailboxes' passwords and no web: a wall, not a job |
| Comunidad | Stays, answering to its person | Its result is that no player's report waits more than a day (Apple asks it), not retention: rule (b). Under Producto it would add a hop to a one-day deadline (Álvaro doubted it, 2026-12-17) |
| SEO | Helper of Orgánico | Same result (people who end up playing), different keys (Search Console, publishing the web) |
| Releaser | Helper of Desarrollo | Reads production's Firestore and runs every hour; Desarrollo has its own API budget |
| La Mesa | A skill and a weekly task of Productor | Same craft (script, voices), no wall between them; a timetable is no reason |
| Releaser (prueba) | Remove | A test copy to compare with the Releaser |
| Secretaría | Remove (Álvaro, 2026-12-17) | Chat-only, no runs, no description; Órdago's main agent is Dirección. Jaime talked to it on 27–28 Nov (11 messages): removing it removes that chat |

Fifteen agents become nine cards in Equipo, three helpers and one skill. Álvaro agreed to all of it on 2026-12-17 except Comunidad under Producto; Jaime's agents change on his yes.

## Slices

1. **An agent answers to an agent.** `agents.reports_to_agent` beside `reports_to`, exactly one of them set (a check); `set_agent_reports_to_agent` (owners; same organisation; refuses a loop); a function giving the person at the top of the chain, which `follows_agent`, `set_agent_access` and the team review use; a helper's `te_necesita` wakes its boss in the helper's chat (the engine, beside `encargar_a_agente`), with a cap on rounds; pgTAP for another organisation, the loop and the top person; rule 6's classification and the main agent's tool. Adds before it removes: `reports_to` keeps its meaning for every app out there.
2. **Equipo's filters**: the pills and the sheet, helpers out of the list, a helper's question on its boss's card; `teamCards` filters; the Maestro flow of Equipo.
3. **The sheet's «A su cargo»** and «Responde ante» choosing an agent; the desktop tree.
4. **The rule where agents are made, and Dirección's `team_shape`** (decision 12): the builder and the main agent propose a skill first; the monthly duty in `apps/engine/src/teamReview.ts` beside `team_daily` and `team_weekly`, with what it reads added to its report, and a decision that draws the team before and after.
- [x] Órdago on the beta (2026-12-17): Correo under Dirección, SEO under Orgánico and Releaser under Desarrollo, set with `db-admin.sh beta PATCH` once slice 1's review was deployed; `agents_chain_guard` accepted all three, so the person at the top can talk in each. Secretaría is deleted and La Mesa merged into Productor and deleted on 2026-12-18, once its episodes were in the programme ([escuchar](../../decisions/escuchar.md)).

## Known gaps

- **A helper's top can still lose the right to talk in it** when a member is removed, or an owner becomes a member (`accept_invitation`, a role change). Nothing checks those against the helpers. At run time the engine hands that helper's asks to the owners (`tell_helper_ask`), so nothing is lost; fix it if it happens.
- **An owner's call racing a direct write on the same agent may deadlock** (the call takes the organisation's lock, then the row; a direct write the row, then the lock in `agents_chain_guard`). Postgres aborts one cleanly; rare enough to leave.

## Progress

- [x] Slice 1 — an agent answers to an agent: `agents.reports_to_agent` (with `reports_to_agent_since`), `agent_person`, `set_agent_reports_to_agent`, `set_agent_reports_to` taking an agent back, `set_agent_access` and `queue_due_decisions` by the person at the top, a removed agent's helpers passed on; the boss woken in its helper's chat (`messages.boss_woken_at`, `boss_wakes_due`, `apps/engine/src/bossWakes.ts`); the main agent's `settings_agent_reports_to` takes `boss_agent_id`; the team review names a helper's boss. pgTAP `agents_under_agents.test.sql`.
- [x] Slice 1's review (`20261218100000_helpers_review.sql`): deleting a boss with its helpers, or a whole organisation, works (a statement trigger passes helpers on, a deferred composite key keeps a boss in the same organisation); loops, the main agent as a helper and a job boss are refused whoever writes, under a per-organisation lock; since and the person follow a boss written directly; the person at the top must be able to talk in every helper below; an ask is never dropped (`hand_helper_ask` tells the person at the top or the owners when the boss can have no turn, and from the third boss turn in a day in a chat); a boss's «te necesita» in its helper's chat tells the person at the top; an ask that answered a person wakes no boss; an ask whose boss turn failed, or still waiting when its helper moves, goes to the person at the top. pgTAP `helpers_review.test.sql`, `helper_asks_reach.test.sql`.
- [x] Slices 2 and 3 — Equipo's filters under General (`components/team/TeamFilters.tsx`, `lib/team/filters.ts`): «Míos» (on by default when any agent is the person's, else everyone's), «Te esperan», «Trabajando» and a sheet (De quién, Cómo están, Área) with «Ver n agentes», kept per person and organisation on the phone (`useTeamFilter`); helpers never a card, their waiting question on their boss's («Correo te espera: …», `teamCards`); counted as `team_filtered` (the export's daily rollup doesn't sum it yet); the sidebar's tree nests helpers under their boss (`teamTree`). The sheet's «A su cargo» (each helper opens its chat) and «Poner a alguien a su cargo» (`a-su-cargo/[id]`), and «Responde ante» choosing an agent too (`possibleBosses`: not itself, nothing under it, no job agent).
- [x] Slice 4 — Dirección keeps the team's shape: `team_shape`, a third review on the 1st of each month at 10:00 (a routine's month is a day of it: «the first Monday» isn't a routine's shape), seeded for every main agent (`20261218200000_team_shape.sql`); it reads each visible agent's job, the start of its instructions from `agents.task` (the record's `AGENTS.md` projected by the sync, no clone), keys, accounts, Google, scheduled tasks, boss and helpers, and 30 days of runs and decisions with how many went against its recommendation (`teamReview.ts` `shapeFrom`), and proposes by the rule `AGENT_OR_SKILL` (`packages/shared/src/agentShape.ts`): who answers to whom, a removal and a split's new agent through their settings tools, a merge or a rewrite as one `pedir_decision`, which counts in the weekly cap (`team_review_proposals` reads the decisions a review asked) and is never taken alone; an organisation's reviews answer one after another (`routines.ts` `lanesOf`); the weekly review leaves the shape to it; the builder and `settings_create_agent` propose a skill first by the same rule.

## Known gaps

- **A review's decision is remembered only by its exact words.** A card is known again by the ids it changes; a decision (`pedir_decision`, a merge or a rewrite) has none, so the engine knows it again only by its class and question, written the same way (case and accents aside, `teamReview.ts` `subjectOf`). An owner's no to «¿Juntamos Correo con Dirección?» refuses that question again, not a rewording of it. What is enforced for decisions is the weekly cap and exact repeats; the rest rests on the prompt and on `recent_proposals`, which shows Dirección every question it asked and what became of it. Answering in words or choosing another option counts as a no.
