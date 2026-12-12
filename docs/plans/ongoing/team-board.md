# Equipo as a board of ghosts, and the agent's page first

**Priority:** high — Equipo looked like a list of chats, so the product reads as «another ChatGPT» (Jaime and Álvaro, WhatsApp audios of 2026-11-26)
**Gate:** none
**Next:** retire this plan to docs/decisions/: it landed in #109 (2026-11-27), and the main agent is named Dirección since #124. A more 3D stage for the ghosts is a new idea if a founder asks for it

Jaime, 2026-11-27, after three rounds of mockups in a session: «tiene que quedar en la pantalla principal más claro los agentes que tienen, lo que están haciendo, en el medio las decisiones, igual que hasta ahora, y luego además cuando entras en los agentes, pues que también salgan las decisiones, si tienes que hacer algo, lo que ha hecho [...] y si le das a escribir, que te saliese ya un chat con él». It follows the founders' audios of 2026-11-26: Álvaro «quitamos la lista de chats y ponemos a los fantasmas en una oficina»; Jaime «no tiene que ser una lista de chats [...] tienen que ser más entidades [...] el fantasma que quiera decir algo, que tenga una notificación arriba». The approved mockup is a picture, not in the repo: `~/Desktop/ghostaff/capturas/propuesta-equipo-2026-11-27.png` (and its `.html`).

## Decisions (Jaime, 2026-11-27)

1. **The tabs stay Equipo · Decisiones · Empresa**, Decisiones in the middle. No talk button in the bar: the mic lives in each chat.
2. ~~**Equipo on a phone, top to bottom:** General first (the people's chat, as today: once there are two people), then the main agent (Secretaría) as a wide card that opens her chat (its line: what she has for you, else the last thing said in her chat, signed, else her job), then the other agents **large, two per row**, each its ghost on a small stage with its department's light. The last tile is «Contratar», as simple as today's «Añadir agente».~~ **Replaced** (Álvaro, 2026-12-09) by [empresa-equipo-decision.md](empresa-equipo-decision.md), decisions 4 and 5: one wide card per agent, with its tag, its goal or figures and its last run, and no organisation name on Equipo. `GhostStage` and `AgentTile` are gone; the tag is `components/team/StageTag.tsx`.
3. **What each ghost is doing shows above it** (beside its name on the cards since 2026-12-09), one tag: «Te espera» when a decision of theirs waits («Te espera · 3» when more than one), else «Trabajando…» while a run or a reply is under way, else nothing (until 2026-12-12 «Nuevo» for something unread, now a dot on the card: empresa-equipo-decision.md, decision 12). Signal colour only for «Te espera».
4. **A tap on an agent opens its chat; its page is the name on top of the chat** (Jaime, 2026-12-02, replacing «a tap opens its page»: «cuando le das al agente lleves al chat [...] y luego si lo vuelves a dar al agente, pues llegas al panel de control»). Opening the agent to find a button to write to it was a step too many; the main agent's card already opened her chat. The page starts with what matters: the ghost in 3D with its tag, its decisions waiting (tap one to answer it), «Últimamente» (what its runs of the last 7 days say they did, newest first), and a main button «Escribir» that opens its chat. The settings (Rutinas, Memoria, Quién puede, Herramientas, Quitar) follow below, as today. *Changed 2026-12-09 by sede-and-trays.md, decision 2: the page is the agent's desk, photo first; «Su mesa | Chat» on top replaces «Escribir» on a phone, and on a desktop the desk stands beside the chat. Changed again 2026-12-12 by agent-sheet.md, decision 7: no switch; the name on top opens the agent's sheet.*
5. **No @ inside an agent's chat**: everyone there is talking to that agent, which already answers any message that mentions nobody (`whoAnswers`, team-chat decision 9). @ is for bringing another agent in, from General or from another agent's chat.
6. **The desktop keeps its list**: the column beside the open chat stays `TeamList` (desktop-web.md, decision 5). *Superseded 2026-12-09 by sede-and-trays.md, decision 1: on a desktop Equipo is these same cards in a grid, and `TeamList` is gone.*
7. **Secretaría needs another name** (Jaime and Álvaro, 2026-11-26). Not this plan: the name is the founders' to pick.

The ghosts' stage could be more 3D (Jaime: «me falta como algo más 3D, pero bueno, está bien»); the page's ghost is already the live 3D model.

## Tasks

- [x] `agentStatus` (pure, unit-tested): waiting decisions, working, unread → the tag.
- [x] Data: open decisions by agent (`useInbox`), working agents (`agent_runs` running, `messages` working), the agent's recent runs (new `listAgentRuns`, RLS already lets whoever sees the agent read them).
- [x] `components/team/`: `GhostStage`, `AgentTile`, `LeadCard`, `GeneralCard`; `TeamBoard` for the phone's Equipo, keeping the test IDs the end-to-end flows use (`general`, `agent-secretaria`, `add-agent`, `no-ai`). The tiles and the stage were replaced by one card per agent on 2026-12-09 (decision 2).
- [x] The agent's page: the overview on top and «Escribir».
- [x] Jest for the status and the board; check on the web at phone width against the local stack.
