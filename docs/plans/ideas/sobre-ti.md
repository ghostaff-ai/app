# «Sobre ti»: what an agent knows about one person, private to them

**Priority:** low — nothing waits on it; every agent chat is shared since group-chat-per-agent, so the private conversations it was designed for do not exist
**Gate:** none; revisit if private chats with an agent return
**Next:** if private conversations come back, decide how it attaches (only where the person is alone with the agent) and build it as designed below

Moved out of [agent-memory.md](../ongoing/agent-memory.md) by Álvaro's decision of 2026-12-09 (/advance decision 36, option a: drop it from that plan and file it as an idea). The options he did not take: use it in shared chats (b), or only where the person is alone with the agent (c).

## The design, as agent-memory.md had it (Jaime, «OK a todo», 2026-11-24)

| Store | In the app | What goes in | Kept in | Attached to |
|---|---|---|---|---|
| **Sobre ti** (one per person) | «Lo que sabe de ti» | That person's preferences and context («prefiere audio», «lleva las cuentas de Madrid») | Postgres, row-level security to that person | only that person's private conversations; never a shared one, never a scheduled run (chat-permissions.md decision 5) |

- **The one store outside the record**, on purpose: the record is shared by the whole organisation and cloned by every run of every agent, so nothing in it can be private to one person. It is data about a person, like `profiles`, and it is the store Jaime was worried about.
- **Runner turns:** the engine writes the person's Sobre ti (when the run answers a private conversation) to `~/memoria/sobre-ti/` outside the clone and reads back what changed when the run reports, with a precondition on each file's hash.
- **Write access:** an agent writes Sobre ti only in that person's private conversation.
- **The screen:** Empresa (Perfil in a personal space) → «Lo que saben de ti»: your Sobre ti in this organisation, the same screens as the other stores, without history, shown only to you.
- **Who sees and edits:** only that person; owners do not see someone else's.
- **Limits:** no history in the first version (agent-memory.md decision 6).
- **Tests:** pgTAP: a member never sees someone else's Sobre ti; Vitest: a shared conversation never gets one; a run's Sobre ti changes applied with the hash precondition.

## Why it was dropped

Group-chat-per-agent (migration 20261128700000, Jaime 2026-11-26) made every agent chat one conversation the whole team reads. A store private to one person has nowhere to be read or written without leaking into a shared chat. Check-ins in a company space wait on the same thing (direccion-goes-after-you.md decision 2).
