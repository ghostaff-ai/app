# An agent that lacks an account asks for it in the chat, and goes on by itself once it is connected

**Summary:** An agent asks for an account it lacks with a card in its message and resumes once it is connected; a Claude subscription gets its tools over a local MCP server.
**Binds:** apps/engine/src/accountAsks.ts, apps/engine/src/toolServer.ts, apps/mobile/lib/hooks/useAccountAsks.ts, supabase/migrations/20261125100000_account_asks.sql

**Context.** A person had to find Conexiones, connect, come back and ask again. Jaime picked a card in the chat (2026-11-23), not a decision in Hoy and not a link in the text.

## Decisions (Jaime, 2026-11-23)

1. **A member asks:** the card only says who can connect it («Lo conecta quien es propietario: Ana»). Next step, once Jaime sees it working: mark the connector in Conexiones for owners («Lo ha pedido Luis para Redes»), from `account_asks`; a push when notifications exist. *Not built: it is [asked-connector](../plans/ideas/asked-connector.md).*
2. **Connected but not given to this agent:** an owner's «Darle acceso» on the card adds the provider to `agents.accounts` through `setAgentAccounts`, the same service function as the agent's tools page. The agent only asked; the owner presses.
3. **No «Ahora no»** in v1: an open card simply stays.
4. **Apps we can't connect:** «Pedirlo» on the card counts it with `requestConnector`; the card reads «Pedido» once the organisation's `connector_requests` has it.

**Rejected ways to resume.** Inside `finishAccountConnect`: it would hold the person's connect screen until the agent finished writing. A message posted as the person («He conectado Notion»): it puts words in their mouth.

## The rights it keeps

- Connecting stays an owner's act in the app, through the provider's sign-in. The agent can only ask; `connect_account` stays `never` in `settings.ts`.
- An agent never gives itself an account (`settings_agent_accounts` refuses its own reach). The «grant» card is an owner pressing a button in the app, not an agent's proposal (decision 2).
- The tool's input never reaches a URL or a query: the card builds the connect from the catalogue id.

## Tools on a Claude subscription (Jaime, 2026-11-22)

Anthropic allows a subscription only through the unmodified Claude Code, whose one door for outside tools is MCP. So each reply gets **one short-lived MCP server inside the engine**, on loopback, with a bearer token for that reply only, serving exactly its gated tools: reads run, writes become an approval card. The token goes in a config file, never on the command line, and the server closes when the reply ends.

**Rejected:** a stdio MCP process, which needs its own channel back to the engine for approvals; requiring an API key for connectors, which leaves the cheapest way to pay with dead ones.

**Seen on the beta:** Jaime connected Google, his bank, MyInvestor and Trade Republic from cards (2026-12-11 and 12), and the agent went on in the same second each time; on 2026-12-11 Dirección read his calendar on a Claude subscription. A write with its «Aprobar» card on a subscription hasn't been seen on the beta.
