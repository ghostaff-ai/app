# Everything ends up in Ghostaff: Dirección knows you, and knows the company

**Priority:** high — Jaime (2026-11-30): «que Ghostaff sea el repositorio final, tanto a nivel personal como de empresa… que el agente tenga todo de mí, que pueda hacer cualquier pregunta de mí y conteste como si fuera yo, o como si fuera mi empresa»
**Gate:** none
**Next:** step 2: Dirección files what reaches it, every time, checked on beta with a real turn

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
| **2. Memory** | What Dirección knows, distilled | **Built, and made for every space by itself:** each space gets its own repo in our Forgejo when it is created ([record-store.md](../ongoing/record-store.md)); Dirección writes what lasts in its `memoria/empresa/`, every agent reads it, the person reads it in the app ([business-brain.md](../ongoing/business-brain.md), [agent-memory.md](../ongoing/agent-memory.md)); each agent also keeps its own store, and each conversation its summary. In a personal space that memory is the memory about the person: there is no other to build. **The gap is use, not storage:** on beta on 2026-11-30 every space had its repo, and in all of them together Dirección had filed one note. «Sobre ti» (private memory inside a shared company space) is a different need and stays in agent-memory.md |
| **3. Initiative** | Dirección going after the person | Routines and a weekly review ([agent-routines.md](../ongoing/agent-routines.md), [direccion-main-agent.md](../../decisions/direccion-main-agent.md)); its first hello. Missing: the interview, a daily check-in, proposing a way in when it pays off |
| **4. Passing on** | Dirección hands each thing to the agent it belongs to | `encargar_a_agente` (direccion-main-agent.md). Missing: agents for a person's life to hand things to (health and metrics, personal money…), from [agent-templates.md](agent-templates.md) |

## Steps, in order

Each is its own plan and its own PR or PRs. The order is chosen so that what the person sends starts to count as early as possible.

1. **Share from the iPhone to Dirección.** [share-sheet.md](../ongoing/share-sheet.md), PR 1, landing 2026-11-30.
2. **Dirección files what reaches it, every time.** [direccion-files-everything.md](../../decisions/direccion-files-everything.md). Today it files only when it judges something durable, and almost never does (one note on all of beta). What comes through a way in (a share, a voice note, later a forwarded mail or a WhatsApp) is filed in the space's memory as it arrives, with the reply saying where, and read before answering. The memory's folders are Dirección's to choose, as today. Checked on beta with a real turn (business-brain.md task 9 was never done).
3. **A voice note to Dirección in one press.** share-sheet.md PR 2: an App Intent (Siri and Atajos with no setup) and a Control Center control the person can put on the Action button. The cheapest daily habit.
4. **Dirección goes after the person** (Jaime, 2026-11-30). [direccion-goes-after-you.md](../ongoing/direccion-goes-after-you.md).
   - **The interview**, the first days of a space, personal or company: what they do, what they use every day, whether they wear a band, what they want from Ghostaff. **Interactive and by voice**: Dirección asks, the person answers with an audio or a text, one question at a time. Its answers go to memory and become a map of the ways in this space could have.
   - **Check-ins are off by default.** Dirección offers them in the interview, and they live in Ajustes too. The person picks **from a catalogue of questions** what they want to be asked and when (for example «¿Cómo has dormido?», «¿Qué has hecho hoy?», «¿Cómo va el entreno?», «¿Qué te preocupa?», «¿Algún gasto?»), because no single question fits everyone. Each one is a routine of Dirección's with a push, answered by audio.
   - **Proposing a way in when it pays off**, with the benefit in one line and a guide to do it ([guided-access.md](../ongoing/guided-access.md)): «si reenvías tus facturas a esta dirección, las archivo yo»; «si conectas la pulsera, cada lunes te cuento cómo has dormido». One at a time, never twice after a no.
5. **A forwarding address per space.** Kind C of connectors.md, way in 4 of business-brain.md: mail forwarded by a filter (all of it, or chosen senders) reaches Dirección, which files it. For a company, `info@` forwarded there. No Gmail reading scope (no CASA).
6. **Ghostaff in WhatsApp and Instagram** (Jaime, 2026-11-30): a chat with Ghostaff inside each, so whatever you see there you forward to it and it ends up with Dirección. Its own plan: [whatsapp-instagram-channels.md](../ongoing/whatsapp-instagram-channels.md).
   - **WhatsApp:** a Ghostaff number on Meta's WhatsApp Business Platform. You forward it messages, audios, photos and documents; its webhook reaches the engine, which knows you by the phone number you confirmed in Perfil and drops them in Dirección's chat of your chosen space. It can answer you there too. A message you start is free to answer for 24 hours.
   - **Instagram:** a Ghostaff Instagram account. Sending it a post or a reel by DM (Instagram's own «Enviar») is how saves reach Ghostaff, since saves have no API. Instagram's Messaging API delivers the shared post to the engine; you are known by linking your Instagram account once.
   - **What only Jaime or Álvaro can do:** Meta Business verification for Ghostaff, a phone number for WhatsApp, the Ghostaff Instagram account linked to the Meta app, and the app's review for messaging. The engine's side can be built and tested with Meta's test number meanwhile.
7. **Connectors that send by themselves.** Every connection gets wearables.md's two modes: «solo cuando lo pida» (today) or «que me llegue todo» (the maker's webhook or a poll on the tick puts what is new in Dirección's way in). Health and mail first.
8. **Agents below Dirección for a person's life**, for it to pass things to: a health and metrics agent first (wearables.md already names it).

## Limits to say out loud

- **Personal WhatsApp has no API.** Ghostaff's own number (step 6) gets what the person forwards to it; it can never read their chats. Unofficial clients break WhatsApp's terms and get the number banned.
- **Instagram saves have no API**: they come by sending them to Ghostaff's account (step 6), by sharing (step 1), or by importing the account's data download.
- **iOS lets no app read another app.** On the iPhone everything that isn't a connector comes in with one tap: sharing, a voice note, Siri.
- **Health data is a special category** (GDPR art. 9): kept only with the person's consent, in the EU, deletable with one button (wearables.md). What an agent reads goes through the space's AI account, which may be outside the EU.

## Open questions

1. ~~Is the daily check-in on by default?~~ No (Jaime, 2026-11-30): offered in the interview and in Ajustes, from a catalogue of questions.
2. Does a company space get the interview on day one? Jaime leans yes («a lo mejor también»), interactive and by voice. To settle once the personal one is built.
3. Which space do things forwarded on WhatsApp or Instagram go to when a person has several? The share sheet's answer (Personal unless chosen) needs a way to choose there: a word in the message, or the last space used.
