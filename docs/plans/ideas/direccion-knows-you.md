# Everything ends up in Ghostaff: Dirección knows you, and knows the company

**Priority:** high — Jaime (2026-11-30): «que Ghostaff sea el repositorio final, tanto a nivel personal como de empresa… que el agente tenga todo de mí, que pueda hacer cualquier pregunta de mí y conteste como si fuera yo, o como si fuera mi empresa»
**Gate:** none
**Next:** step 2 below: write the design of the personal space's memory as a person's memory (its folders, and Dirección filing what comes in), against that day's `memory.ts`

## What Jaime wants (2026-11-30)

- **Ghostaff is where everything ends up**, personal and company. A person's life (what they did today, their health, what they save, their mail) and a company's (its mail, its tools, what its people do) reach it **without anyone having to do anything**, like a mail forwarding rule: «que todas las cosas de la empresa hicieran un forwarding a Órdago sin que yo tuviese que hacer nada».
- **Dirección receives everything and passes it on** to the agents below it: «que el usuario a Dirección le acabe mandando todo de su vida… y que luego Dirección lo distribuya hacia los agentes de debajo».
- **Either it reaches Dirección, or Dirección goes after the person**: an agent that leads the conversation towards what it still lacks.
- **People don't know what they want.** They don't know they want Gmail connected, or their WhatsApp. Ghostaff has to educate them, and **Dirección does it**, starting with an interview: «que dirección sea lo suficientemente inteligente para ir direccionando al usuario hacia un tema o a otro».
- **Anything from anywhere on the iPhone**, with one button the app provides: the person never builds a shortcut.
- **The same for a company**: Dirección of Órdago should know what Álvaro and Jaime know without them telling it.

## «Knowing everything» is three things, not storage

Capture, distil, find. A Whoop screenshot and a voice note («dormí fatal, discusión con X») stay as they came, in the chat. Dirección writes what lasts («semana 48: sueño malo, estrés por X») in the space's memory. When the person asks «¿por qué rindo peor los lunes?», it searches there and crosses it with the rest. Keeping everything raw and nothing distilled is a pile, not a memory; distilling without keeping the raw loses what a better question would need later.

## The four pieces, and what exists today

| Piece | What it is | Today |
|---|---|---|
| **1. Ways in** | How things reach Dirección | The chat (text, voice notes, files); sharing from any iPhone app ([share-sheet.md](../ongoing/share-sheet.md), 2026-11-30); connectors the agents ask on demand ([connectors.md](../ongoing/connectors.md)); Whoop half way ([wearables.md](../ongoing/wearables.md)). Missing: a voice note in one press, a forwarding address per space, connectors that send by themselves |
| **2. Memory** | What Dirección knows, distilled | **Built:** each space's record has `memoria/empresa/` (the main agent writes it, every agent reads it, the person reads it in the app), each agent's own store, a summary of each conversation and a search over it ([agent-memory.md](../ready/agent-memory.md), [agent-context.md](../ongoing/agent-context.md), [business-brain.md](../ongoing/business-brain.md)). **In a personal space, the space's memory is the memory about the person** (agent-memory.md: a personal space «has its own record, so what you keep for yourself there is in its Empresa store»). Missing: a shape for a person's memory (it is shaped for a business today) and Dirección filing what comes in by itself. «Sobre ti» (private memory inside a shared company space) is a different need and stays in agent-memory.md |
| **3. Initiative** | Dirección going after the person | Routines and a weekly review ([agent-routines.md](../ongoing/agent-routines.md), [direccion-main-agent.md](../ongoing/direccion-main-agent.md)); its first hello. Missing: the interview, a daily check-in, proposing a way in when it pays off |
| **4. Passing on** | Dirección hands each thing to the agent it belongs to | `encargar_a_agente` (direccion-main-agent.md). Missing: agents for a person's life to hand things to (health and metrics, personal money…), from [agent-templates.md](agent-templates.md) |

## Steps, in order

Each is its own plan and its own PR or PRs. The order is chosen so that what the person sends starts to count as early as possible.

1. **Share from the iPhone to Dirección.** [share-sheet.md](../ongoing/share-sheet.md), PR 1, landing 2026-11-30.
2. **The personal space's memory as a person's memory.** The folders a life needs (for example `salud/`, `trabajo/`, `gente/`, `objetivos/`, `dia-a-dia/` by week), set up for a personal space in place of a business's; Dirección's instructions in a personal space: from every message, file or note, keep what will still be true tomorrow, in its place, and say where; read it before answering. The person sees and corrects it in Perfil. Nothing new to store: the record and the memory tools exist.
3. **A voice note to Dirección in one press.** share-sheet.md PR 2: an App Intent (Siri and Atajos with no setup) and a Control Center control the person can put on the Action button. The cheapest daily habit.
4. **Dirección goes after the person.**
   - **The interview**, the first days of a space: what they do, what apps they use daily, whether they wear a band, what they want from Ghostaff. Its answers go to memory (step 2) and become a map of the ways in this space could have.
   - **A daily check-in** the person can turn off or move: «¿Qué tal hoy? Mándame un audio». A routine of Dirección's with a push.
   - **Proposing a way in when it pays off**, with the benefit in one line and a guide to do it ([guided-access.md](../ongoing/guided-access.md)): «si reenvías tus facturas a esta dirección, las archivo yo»; «si conectas la pulsera, cada lunes te cuento cómo has dormido». One at a time, never twice after a no.
5. **A forwarding address per space.** Kind C of connectors.md, way in 4 of business-brain.md: mail forwarded by a filter (all of it, or chosen senders) reaches Dirección, which files it. For a company, `info@` forwarded there. No Gmail reading scope (no CASA).
6. **Connectors that send by themselves.** Every connection gets wearables.md's two modes: «solo cuando lo pida» (today) or «que me llegue todo» (the maker's webhook or a poll on the tick puts what is new in Dirección's way in). Health and mail first.
7. **Agents below Dirección for a person's life**, for it to pass things to: a health and metrics agent first (wearables.md already names it).

## Limits to say out loud

- **Personal WhatsApp has no API.** Ghostaff can have its own WhatsApp number (the Business Platform) that the person forwards to; it can never read their chats. Unofficial clients break WhatsApp's terms and get the number banned.
- **Instagram saves have no API**: they come by sharing (step 1) or by importing the account's data download.
- **iOS lets no app read another app.** On the iPhone everything that isn't a connector comes in with one tap: sharing, a voice note, Siri.
- **Health data is a special category** (GDPR art. 9): kept only with the person's consent, in the EU, deletable with one button (wearables.md). What an agent reads goes through the space's AI account, which may be outside the EU.

## Open questions

1. Is the daily check-in on by default in a personal space, or does Dirección offer it in the interview?
2. Does a company space get the same interview (aimed at the company) on day one, or only once it has a few people?
