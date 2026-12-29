# The main agent can change any setting a person can, and an owner approves each change

**Summary:** Each setting is defined once for the screen and the main agent; a change runs only after an owner approves it, as that owner, inside fixed hard limits.
**Binds:** packages/shared/src/services/settings.ts, apps/engine/src/settings.ts, apps/engine/test/settings.test.ts

## Decisions (Álvaro, 2026-11-23)

1. **Configuration only.** Code changes go through the developer agent, as pull requests.
2. **Only the main agent**, Secretaría (`isMainAgent`: the role, `agents.is_main`). Other agents ask it.
   **Changed 2026-12-29 ([agent-builder.md](../plans/ongoing/agent-builder.md) decision 4):** any agent also proposes changing what it is itself: its name, line, look, department and instructions (`settings_update_agent` without `agent_id`). Never its accounts, who sees it or how much it decides alone.
3. **Every change waits for an owner's «Aprobar».** Reading the settings needs no OK. Later, each kind of change can earn autonomy like any other kind of decision (the product plan's autonomy ladder).
4. **The OK is asked where the person already is:** a card in the conversation when someone asked there; a decision in Hoy when the agent proposes on its own (decision 8).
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
- **An agent's instructions:** `settings_update_agent` carries the version of the text it was written against (`instructionsVersion`), and approving it is refused if they changed since, so an old card never undoes a newer text. The card shows the lines that go and come, and opened, the whole new text. `update_agent` leaves them owed to the record (`agents.task_unwritten`); the engine's sync writes `agentes/<slug>/AGENTS.md`.
- **Per-agent accounts:** `agents.accounts` (`20261123000000_agent_accounts.sql`, `set_agent_accounts`). null means every connected account, including later ones. In chat, `restrictTo` gives each agent only its own accounts. Screen: Equipo → agent → Herramientas. (`agents.tools` is something else: the Claude Code tools of a run on our own runner.)

**A routine's turn proposes too** (decision 8): it reads a members-only view, gets no tool that needs a person, and its card has no requester (`requested_by` null), so it goes to the owners' Decisiones.

**Seen on the beta (2026-12-22):** Dirección's reviews proposed four changes nobody had asked for (2026-12-14, 17 and 21) and an owner approved each from its card.

**Not built:** settings tools for an agent on our runner (`runTools.ts` gives a run only its accounts' tools).
