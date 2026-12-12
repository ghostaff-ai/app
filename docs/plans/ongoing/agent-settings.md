# The main agent changes the app's settings

**Priority:** high — Álvaro (2026-11-23) wants this from the start: everything an organisation can configure, its agents can configure too
**Gate:** none
**Next:** a founder checks on the beta that a routine of Dirección («cada lunes, mira cómo va el equipo y propón lo que haga falta») brings its proposals to Decisiones; then [agent-sheet.md](agent-sheet.md) slice 3 gives Dirección its own timetables for it. Decision 8 landed 2026-12-12; «Deshacer» in #221 (1b42034, 2026-12-09); Open item 4 already holds for the ghostaff runner (runTools.ts restrictTo)

## The idea (Álvaro, 2026-11-23)

Anything an owner can change in the app, the organisation's main agent (Secretaría) can change too, inside fixed limits, and every change is accepted as a decision. It is decision 16 of the product plan ([ghostaff-producto.md](https://github.com/ordago-app/business/blob/main/docs/plans/ideas/ghostaff-producto.md)), next to «Ghostaff usa Ghostaff». This is configuration only. Changing the code is the developer agent's job ([developer-agent.md](../ongoing/developer-agent.md)).

## Decisions (Álvaro, 2026-11-23, all the proposed picks)

1. **Configuration only.** Code changes go through the developer agent, as pull requests.
2. **Only the main agent**, Secretaría (`isMainAgent`: the role, `agents.is_main`). Other agents ask it.
3. **Every change waits for an owner's «Aprobar».** Reading the settings needs no OK. Later, each kind of change can earn autonomy like any other kind of decision (the product plan's autonomy ladder).
4. **The OK is asked where the person already is:** a card in the conversation when someone asked there; a decision in Hoy when the agent proposes on its own (not built yet: today the agent proposes only in chat).
5. **Hard limits, never allowed even with an OK:**
   - connecting or disconnecting accounts, or touching keys;
   - changing owners or roles, or removing people;
   - deleting the organisation or any data;
   - widening its own reach;
   - changing this list.
   It can prepare an invitation, as a member only.
   **Changed 2026-11-28 (Jaime, [direccion-main-agent.md](direccion-main-agent.md) decision 2):** removing an agent left this list. The main agent proposes it (`settings_remove_agent`) and an owner approves it, like any other change; the main agent itself is never removed.
6. **A rule, not a feature.** Every setting is defined once, and both the screen and the agent use that definition. A test fails when a setting has not been classified. AGENTS.md says so.
7. **First slice:** which connected accounts each agent may use (new, with its own screen), plus the settings that already exist.
8. **A change an agent proposes on its own** (Álvaro, 2026-12-09, /advance decision 39, option a): an unasked routine turn reads a members-only view of the settings (nobody asked, so there is no person to read as), and its cards go to the owners' Decisiones deck. Not (b) the engine acting as the routine's creator, not (c) wait.

## How it works

- **One catalogue:** `packages/shared/src/services/settings.ts`. `SETTING_TOOLS` holds the agent's tools, built on the same service functions the screens call. `DATABASE_FUNCTIONS` classifies every function in `supabase/migrations/`: `agent` (with its tool), `never` (with the reason) or `not_a_setting`. `apps/engine/test/settings.test.ts` fails on a function nobody classified, and on an `agent` entry without a tool that waits for approval.
- **No back door.** The engine never changes a setting with the service role. Reads run as the person who asked, so the agent sees what that person sees in the app. A change runs only after an owner approves it, with that owner's own session (`apps/engine/src/settings.ts`, `asPerson`). The database then checks it exactly as if the owner had made it on the screen. That the person's token takes precedence over the service key was checked against local Supabase on 2026-11-23: the same query returned rows with the service key and none with the person's token.
- **The card says what changes.** Each tool's `describe` writes the label and a «Ahora: … / Después: …» preview. Bad input never becomes a card: the agent hears why instead.
- **Its own reach.** `settings_agent_accounts` refuses the proposing agent itself. `settings_agent_autonomy` too: how much it decides alone is a person's choice.
- **Per-agent accounts:** `agents.accounts` (`20261123000000_agent_accounts.sql`, `set_agent_accounts`). null means every connected account, including later ones. In chat, `restrictTo` gives each agent only its own accounts. Screen: Equipo → agent → Herramientas. (`agents.tools` is something else: the Claude Code tools of a run on our own runner.)

## Done

- [x] Catalogue, parity test and AGENTS.md rule
- [x] Per-agent accounts: migration, pgTAP test, screen, used in chat
- [x] Secretaría's tools: read; add an agent; an agent's accounts; a member's access to an agent; the order and names of AI accounts, and how they are picked (`settings_ai_pick`, 2026-11-30, [multiple-ai-accounts.md](multiple-ai-accounts.md) decision 2); invite (as a member) and withdraw an invitation
- [x] Approval runs as the approving owner
- [x] A company's name and logo (Álvaro, 2026-11-28): Empresa → «Nombre y logo» for its owner; `settings_rename_organization` and `settings_set_logo` for Secretaría. A logo it proposes is a photo a person sent in the same conversation, by file name; on approval the engine copies it into `avatars/orgs/<org>/` and the owner's session points the company at it (`set_organization_logo`, `apps/engine/src/orgLogos.ts`). A personal space has neither.
- [x] `settings_read` tells the whole agent (2026-11-27, Jaime: Secretaría said Órdago had no routines, no connected accounts and agents that overlap): each agent's `job` (its description; a ghost is only its drawing), `runs` (`chat_only` or `own_runner`), its `schedule` (cron, `AGENT_SCHEDULE_TIMEZONE`), the `keys` it gets (names from `agents.secrets`, never values) and its `repos`. Not yet: the organisation's Google Cloud account (`cloud_accounts` is closed to people), and key names from the keys table once [secrets-from-the-app.md](secrets-from-the-app.md) slice 1 lands.

## Open

- [x] An «Deshacer» on a done settings card (#221).
- [x] A settings change proposed on the agent's own initiative, decision 8 (2026-12-12). In a routine's turn of the main agent (`answerRoutine`; not one of its questions) the engine gives it every settings tool but those that need a person (`PERSON_TOOL_NAMES`: a routine or question the person approves, their pushes, a logo from a photo they sent), with `SettingsContext.membersOnly`: read with the engine's own client, only the agents every member who is not an owner may see (`agents_every_member_sees`, `20261213100000_agents_every_member_sees.sql`, pgTAP `agents_every_member_sees`), no invitations and no access lists; a proposal about an agent outside that view is refused. Its proposals have no requester (`requested_by` null) and are an owner's to approve, so they reach the owners' Decisiones like any action card (`my_pending_actions`); one only the asker may approve is refused. A routine message with a card is never deleted for its `SIN NOVEDAD`. Decided while building: the view is the least-privileged member's, not a separate copy of the settings, because what Dirección writes in its chat is read by everyone who sees it; an organisation of owners only sees everything. Not done: the main agent's runs on our runner (its own timetable, deep work) still have no settings tools.
- [ ] The agent's own rules as settings, once they exist in the app. Its timetable is one already: `settings_agent_schedule` ([agent-sheet.md](agent-sheet.md), slice 2); its routines are [agent-routines.md](agent-routines.md)
- [ ] Agents on a runner (`ordago_job`, `ghostaff`) honour `agents.accounts` when they get connected accounts
