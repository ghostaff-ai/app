# Using Ghostaff from your own tools, such as Claude Code

**Priority:** medium — nobody is blocked, but it shapes how every connector is built, and the founders, who work in Claude Code, can't use Ghostaff's connections from there
**Gate:** decision:do we build the first slice, and how does a person sign in from outside
**Next:** check how Claude Code signs in to a remote MCP server and whether Supabase Auth can be its authorization server, then write the first slice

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

1. **Reading first.** The reading tools of one connector, Correo (`correo_buscar`, `correo_leer`), for organisation Ghostaff on beta.
2. **Writes, with their approvals.** A write leaves the same card, answered in the app, and the caller is told it is waiting.
3. **Talking to the agents** from outside, if the first two are used.

Rules, whatever the design:

- The caller is a person, never an organisation's key: the engine checks their membership on every call, as it does for the app.
- No tool skips its approval because it was called from outside.
- The account's password or token never leaves the vault; only a tool's result does.
- The person sees where they are signed in, and can end it there. Leaving the organisation ends it too.

## Open questions

1. **Sign-in.** OAuth as the MCP specification asks, or a personal token made in the app. OAuth is the better fit: no secret to copy (invariant 3).
2. **Which accounts a person reaches.** In the app, accounts are given to agents (`agents.accounts`), not to people. Does a member reach every connected account, only those of agents they may talk to, or only with an owner's yes? This is the question that matters most for privacy.
3. **Where an approval card goes** when there is no conversation.
4. **What leaves.** A result read from outside goes to the person's own AI account, beyond our EU storage (invariant 2). What do we tell owners, and may they switch the door off?
5. **Limits** per person, and a trace of what was read from outside.

## Done when

A founder reads a connected mailbox from Claude Code through Ghostaff for two weeks, and no longer needs a separate tool for that mailbox.
