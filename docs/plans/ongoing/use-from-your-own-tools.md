# Using Ghostaff from your own tools, such as Claude Code

**Priority:** medium — nobody is blocked, but it shapes how every connector is built, and the founders, who work in Claude Code, can't use Ghostaff's connections from there
**Gate:** none
**Next:** Álvaro reads Órdago's mailbox from Claude Code instead of agent-mail until 2026-12-28 (Handoff 4); what he misses picks the next piece

**Goal:** a person adds Ghostaff to Claude Code once, signs in as themselves, and uses the accounts their organisation has connected (its mail, its calendar…) from there, with the permissions and approvals they have in the app.

## Why

Álvaro, 2026-12-14. Product decision 18 in [`ghostaff-producto.md`](https://github.com/ordago-app/business/blob/main/docs/plans/ideas/ghostaff-producto.md), and invariant 5 in [AGENTS.md](../../../AGENTS.md): made for people who aren't technical, open to those who are.

- **One connection, two ways in.** Today someone technical connects their mail in Ghostaff for its agents, and again in a tool of their own for Claude Code.
- **We feel the gaps.** A founder with a personal tool that works never notices what Ghostaff's version lacks. This is «Ghostaff uses Ghostaff» for the connectors.
- **It doesn't replace the app.** Claude Code is better for building; the app, for approving from a phone, agents that work while the computer is off, and sharing with a team. The same person uses both.

Jaime raised a near idea on 2026-11-24: a technical member talking to the agents from their own Claude Code ([agent-memory.md](../ongoing/agent-memory.md), Out of scope).

## What exists to build on

- **One shape of tool.** Every connected account reaches an agent as `AgentTools` (`apps/engine/src/tools.ts`), which already says which tools write.
- **Those tools served over MCP.** `toolServer.ts` does it for one reply and the runner for one run, both on loopback behind a short-lived token. Neither is a public door.
- **Approvals.** A write becomes a card for an owner (`actions.ts`). Cards live in a conversation today; a call from outside has none.
- **A first credential for outside use.** `GET /answers` takes a read key an owner makes, kept as a hash ([approvals-and-autonomy.md](../../decisions/approvals-and-autonomy.md)). It belongs to an organisation, not to a person.

The **record's** door is separate: git over HTTPS to the record store, in [ordago-record-flip.md](../ongoing/ordago-record-flip.md), item C. This plan is the accounts' tools, and perhaps the agents later.

## Approach

A remote MCP server in the engine. MCP rather than a public REST API, because it is what Claude Code and similar tools already speak; a general API waits for someone who needs it.

1. **Reading first.** The tools that read, of every connected account (decision 3); tried first with a mailbox of organisation Ghostaff on beta.
2. **Writes, with their approvals.** A write leaves the same card, answered in the app, and the caller is told it is waiting.
3. **Talking to the agents** from outside, if the first two are used.

Rules, whatever the design:

- The caller is a person, never an organisation's key: the engine checks their membership on every call, as it does for the app.
- No tool skips its approval because it was called from outside.
- The account's password or token never leaves the vault; only a tool's result does.
- The person sees where they are signed in, and can end it there. Leaving the organisation ends it too.

## Decisions (Álvaro, 2026-12-14: «go», with 3 widened)

1. **Sign-in: Supabase Auth's own OAuth 2.1 server**, the person approving the client on the app's `/autorizar` screen. No personal key to copy. **Each client is registered by hand; dynamic registration stays off** (Álvaro, 2026-12-14): with it, anyone could register an app called «Claude Code» and phish a person into «Permitir», and the token is their whole session (Known gaps). Reopen it once that gap is closed and the screen shows where the answer goes.
2. **Owners only, at first.** A member reaches nothing yet; which accounts a member may reach is open question 2.
3. **Every connected account's reading tools, from the start** (Álvaro widened it from mail only): the same read-only set a run gets (`runAgentTools`, `accounts: null`), so a connector built tomorrow is served with no change here. A bank, which needs an owner to name it for an agent, is left out the same way.
4. **Every call noted** in `outside_tool_calls` (who, client, organisation, tool; never the input or what it read) before it runs; a call that can't be noted doesn't run.

## Slice 1, built (branch `feat/own-tools-mcp`)

- `apps/engine/src/ownTools.ts`: `/mcp`, stateless (a server and transport per request); a 401 with `WWW-Authenticate: Bearer resource_metadata=…` without a token; `/.well-known/oauth-protected-resource[/mcp]` naming `<SUPABASE_URL>/auth/v1`; tools named `<organisation slug>__<tool>`, read-only, kept 60 s per person.
- **A token issued to an outside client** (its `client_id` claim) **is refused by every other engine route** (`app.ts`), so this door does only what `/mcp` serves.
- `supabase/migrations/20261214500000_outside_tool_calls.sql`: engine only, as `stray_jobs`.
- `apps/mobile/app/autorizar.tsx`: outside the guarded groups; signed out, the sign-in first on the same screen (`components/auth/SignIn.tsx`, which `/entrar` now renders), then «Permitir» or «No permitir»; `AuthContext` calls `supabase.auth.oauth`.
- `supabase/config.toml`: the OAuth server on locally, `authorization_url_path = "/autorizar"`, dynamic registration off as in beta.

## Handoff

1. **Beta's Supabase, set 2026-12-14** (Authentication): OAuth Server on, path `/autorizar`, dynamic registration off; Site URL `https://ghostaff.ai/app` (it was `http://localhost:3000`), which the approval address is built from. One OAuth app, «Claude Code»: public (PKCE, no secret), redirect `http://localhost:8976/callback`. Production needs the same, with its own app and Site URL. Only the dashboard holds these.
2. **Add it to Claude Code** (the client id is public):
   `claude mcp add --scope user --transport http --client-id 82699c86-861d-45f8-9150-f3136d81e2cb --callback-port 8976 ghostaff https://engine-1002624835789.europe-west1.run.app/mcp`, then `/mcp` › ghostaff › Authenticate. The server's name must be `ghostaff`, or a long tool name can pass Claude Code's limit of 64.
3. **The first sign-in worked, 2026-12-14.** Álvaro ran `claude mcp login ghostaff` in his own terminal (it needs an interactive one), signed in and pressed «Permitir». A fresh Claude Code session then had `ghostaff__google_calendar_list_events` (the Ghostaff space's Google Calendar, the only readable account in a space he owns), called it and got an answer; `outside_tool_calls` noted the call with the client's id. So discovery, the hand-registered client, `resource`, approval, the code exchange and `getUser` on the issued token all hold.
4. **Mail works, 2026-12-14.** Álvaro connected Órdago's Gmail mailbox in the Órdago space (Conexiones › Correo), and a fresh Claude Code session searched it and read a message through `ordago__correo_buscar` and `ordago__correo_leer`. He now uses it from Claude Code in place of agent-mail for the two weeks of the migration (`_workspace` plan `repos-to-ghostaff`, to 2026-12-28), noting what he misses. That list picks what comes next (drafts with approval cards, members, a screen to see and end connected tools).
5. **The same mailbox is still reached a second way.** Órdago's agents Correo and Finanzas log into it with the organisation's secret `correo-gmail` and a script, not through the connection. Proposed, not decided: move both to the connection, then delete the secret. `info@ordago.club` (`correo-info`) is not connected as a mailbox yet.

## Known gaps

- **The token is the person's whole session against Supabase.** The engine refuses it outside `/mcp`, but PostgREST still takes it with the person's row-level security, so a client holding it could do there what the person can in the app. Supabase's OAuth server has no custom scopes yet; closing it means policies that check `auth.jwt() ->> 'client_id'`, or a token the engine mints for `/mcp` only. Owners only, and their own tool, until then.
- **No screen yet for where you're signed in** (`supabase.auth.oauth.listGrants` and `revokeGrant` exist). Until it comes, ending a tool's access is signing out everywhere.
- **A member's calls, writes with their cards, and the agents** are slices 2 and 3.

## Open questions

1. **Sign-in.** OAuth as the MCP specification asks, or a personal token made in the app. OAuth is the better fit: no secret to copy (invariant 3).
2. **Which accounts a person reaches.** In the app, accounts are given to agents (`agents.accounts`), not to people. Does a member reach every connected account, only those of agents they may talk to, or only with an owner's yes? This is the question that matters most for privacy.
3. **Where an approval card goes** when there is no conversation.
4. **What leaves.** A result read from outside goes to the person's own AI account, beyond our EU storage (invariant 2). What do we tell owners, and may they switch the door off?
5. **Limits** per person, and a trace of what was read from outside.

## Done when

A founder reads a connected mailbox from Claude Code through Ghostaff for two weeks, and no longer needs a separate tool for that mailbox.
