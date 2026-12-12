# Telegram as a connection: agents read a person's chats and leave drafts

**Priority:** low — wait until `agent-telegram` has been used for a while
**Gate:** blocked:alvaro-francisco-gil/agent-telegram — the personal version is used and its rules are proven first (recheck 2026-02-15)
**Next:** read what `agent-telegram` learned (its README and decisions), then decide whether customers get this and how they sign in

**Goal:** A person connects their own Telegram in Conexiones, the way they connect a mailbox in «Correo», and their agents can read their chats and leave drafts that the person sends themselves.

## Context

Álvaro, 2026-12-13: Telegram starts as a personal repo, `agent-telegram`, built like `agent-mail`, «but maybe at some point we add it to Ghostaff», the same way his mail went from `agent-mail` to Conexiones › Correo ([mail-from-direccion.md](../ongoing/mail-from-direccion.md), [connectors.md](../ongoing/connectors.md)). Correo already keeps `agent-mail`'s promise inside Ghostaff: read without marking anything read, drafts, never sending.

## Approach

Port what `agent-telegram` proves, the way Correo ported `agent-mail`: the same tools (read, search, draft), the same «no send path» rule and its test, the session kept in the vault (invariant 3), one connection per person, never per organisation, since it is that person's account.

## Open questions

- **Signing in as the person.** Telegram has no OAuth and no read-only login: the session is the whole account and could send. Is that acceptable to ask of a customer, and how does the app say so?
- **Telegram's rules for a hosted client.** Each person brings their own `api_id`, or Ghostaff registers one: check Telegram's API terms for a service running sessions for other people.
- **Where it runs.** A long-lived MTProto session doesn't fit a request to the engine; a run on our runner per read, or a small service holding sessions.
- **The import of a chat into General** ([chat-import.md](../ongoing/chat-import.md) once it lands) could read straight from the connection instead of an export.
