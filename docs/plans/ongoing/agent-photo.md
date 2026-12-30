# Each agent's photo: blocks it keeps, drawn by the app

**Priority:** high — the way Órdago's panel converges into Ghostaff (desktop-web.md), and what makes an agent's work readable at a glance
**Gate:** blocked:Álvaro tries PR 5 on his phone (the swipe, the long press, «+»)
**Next:** that try; then retire this plan. The other check is done (2026-12-22): on 2026-12-21 Ghostaff's Dirección, a chat agent with no photo, proposed its first block and a founder's yes added it

Jaime, 2026-11-27, after mockups of Redes and Comercial: «escríbelo y mételo en el código». Órdago's panel shows goals, retention, adoption, the Redes calendar, the organisers' funnel: «elementos que nos están dando los agentes para entender las acciones que están tomando, para entender la empresa». Ghostaff should show them too, for every customer, without a panel built per customer. The mockups are pictures, not in the repo: `~/Desktop/ghostaff/capturas/propuesta-graficos-agentes-2026-11-27.png` and `propuesta-bloques-redes-comercial-2026-11-27.png`.

## Decisions (Jaime, 2026-11-27)

1. **Blocks from a fixed catalogue, not pages the agent writes** (option A over B). The agent chooses which blocks and keeps their data; the app draws them with its own components, the same for every customer. An agent never changes the app: a type the app doesn't know is skipped, text is drawn as text, a file that doesn't parse leaves the last good photo. Pages written by an agent (option B) stay out until a block can't do the job.
2. **Blocks, not just charts**: a goal with its path to the target, a figure with its change, a series, headlines (did, found, changes), a list with a state. Later, when an agent needs them: table, cohorts, funnel, calendar, list with images, map.
3. **One file per agent in its record**, `agentes/<slug>/foto.yaml`, with history like any file. Each agent writes only its own (the record's hook). The sync projects it into `agent_photos`; the app reads that, never the record (invariant 4).
4. **Who does what.** Ghostaff builds each block type once, for everyone. A person asks in the agent's chat («quiero ver cada semana cuánta gente vuelve»), or accepts what the agent proposes. The agent adds the block (the only time the structure changes) and refreshes its data on each run, from whatever its connections reach (BigQuery, Meta, the record). The app redraws it.
5. **The agent proposes what to show.** An agent with no photo proposes what it would keep on it, so a customer with nothing inventoried still gets one (Jaime: «si el usuario no tiene nada inventoriado, que el agente proponga qué mostrar»). How it proposes is decision 8.
7. **An agent's settings go behind a gear** on top of its page (Rutinas, Memoria, Quién puede, Herramientas, Quitar), and its 3D ghost scrolls away with the page (Jaime, 2026-11-27, trying PR 1: the page is now what it does, not how it is set up).
6. **Where it shows**: on the agent's page, «Su foto», after what waits for you and before «Últimamente». Every agent's goal together in Empresa («Cómo va cada área») is PR 4.
8. **A proposal is answered like a decision** (Álvaro, 2026-11-28: «no quiero hacer los widgets a mano; que los agentes propongan los que creen que le gustarán al usuario, igual que las decisiones»). It replaces «propose in your last message», which nobody saw as a chart. The agent writes one block, with its real data and why, as its file's `propuesta`; the person sees it drawn, as a card in Decisiones and faded under «Su foto», with «Añadir» and «Ahora no»:
   - **Stored in the photo file, not as a decision**: no change to Órdago's `por-decidir/` format (code rule 4). The engine moves the block into `bloques` at once on «Añadir», or its title into `descartadas` on «Ahora no», committed signed with who answered; an agent never proposes a title in `descartadas` again.
   - **One at a time per agent**, whenever it sees something worth following, not only when it has no photo. Whoever may talk to the agent answers; «Más tarde» puts it aside on that screen only, as a proposal has no snooze of its own.
   - **A type the catalogue lacks** (a funnel, a calendar): the agent proposes the closest one and says so in `motivo`; that is how we learn which type to build next. Pages written by an agent stay out (decision 1).
   - A block a person asks for in the chat still goes straight into `bloques`.

## The file

```yaml
# agentes/producto/foto.yaml — written by the agent
actualizado: 2026-11-27T09:12:00+01:00
bloques:
  - tipo: meta
    titulo: Vuelven a la semana siguiente
    unidad: '%'
    base: 22              # where it started
    desde: 2026-09-01
    objetivo: 40          # where it has to get
    fecha: 2027-03-31
    serie: [[2026-09-01, 22], [2026-10-01, 26], [2026-11-24, 31]]
  - tipo: cifra
    titulo: Jugadores activos
    valor: 1284
    cambio: 0.06          # +6 % against the last period
    periodo: semana
  - tipo: serie
    titulo: Partidas por semana
    forma: barras         # lineas (default) or barras
    puntos: [[2026-11-03, 3720], [2026-11-10, 3990], [2026-11-17, 3910]]
  - tipo: titulares
    hizo: Cuadró 39 de los 42 movimientos de noviembre.
    encontro: Proveedor Norte no manda factura desde agosto.
    cambia: Le reclamo las facturas cada mes.
  - tipo: lista
    titulo: Esta semana
    elementos:
      - { titulo: 'Reel: el órdago más caro', detalle: 'Mañana 19:00', estado: espera }
      - { titulo: 'Carrusel: 5 señas', detalle: '2.310 de alcance', estado: hecho }
propuesta:                # one block waiting for «Añadir» or «Ahora no» (decision 8)
  motivo: Para ver si los reels van a más.
  bloque: { tipo: serie, titulo: Alcance por semana, forma: barras, puntos: [[2026-11-10, 1200], [2026-11-17, 1800]] }
descartadas: [Seguidores por ciudad]   # written by Ghostaff on «Ahora no»; never proposed again
```

Limits: 12 blocks, 200 points a series, 20 items a list, 200 characters a text, 40 KB a file (20 until PR 5, which keeps archived blocks in it). A block that breaks them, or of a type Ghostaff doesn't draw, is skipped and named; the rest show. A goal's verdict (above, on or below its path) is computed by Ghostaff from `base`, `desde`, `objetivo` and `fecha`, never written by the agent.

## Days (2026-12-30)

Jaime, on the health agent's panel: «me gusta además que pasemos a esa división por días en los widget porque puede ser una nueva vista que los agentes puedan también utilizar».

- **Three more kinds of block, for any agent:** `medidores` (one to three rings, each with its value or a dash and what it waits for), `desglose` (what a figure is made of, a row per part, with its level or how it moved) and `tramos` (a stretch of time split among lanes). A `serie` may carry its usual range (`normal`) and what to say large (`destacado`, `nota`). Drawn with react-native-svg, already in the app: no new library.
- **A panel per day** is a file of its own, `agentes/<slug>/dias/AAAA-MM-DD.yaml`, in the photo's format with only `bloques`. The sync projects it to `agent_photo_days`, the newest 400 of each agent. The photo stays for what doesn't depend on the day.
- **In the app**, over the agent's widgets: the week, arrows to the day before and after, and that day's widgets. A day without a panel can't be picked. People's widget settings apply by title, so an agent keeps the same titles every day; changing them by hand from a day isn't offered yet.
- **Chat agents** write one with `photo_day_write`; runner agents, with git. None starts one unless asked.

## Tasks

**PR 1, the photo on the agent's page**
- [x] `packages/shared/src/record/photo.ts`: `readPhoto` (Spanish file → typed blocks, skipped ones with why), `goalVerdict`, limits; vitest.
- [x] Migration `agent_photos` (agent, org, blocks, skipped, sha, error, updated_at), read by whoever may see the agent, written only by the engine; pgTAP.
- [x] Engine: `projectPhotos` on the sync tick for every agent with a slug, both record hosts; the store's two methods; tests.
- [x] The record's hook: `agentes/<own>/foto.yaml` only its own agent.
- [x] Runner agents' prompt: where their photo is, its format, «no inventes datos», and decision 5.
- [x] App: `getAgentPhoto`, `components/photo/` (goal, figure, series, headlines, list), «Su foto» on `agente/[id].tsx`; jest.

**PR 2, chat agents keep a photo too**
- [x] `apps/engine/src/photo.ts`: `photo_view` and `photo_write` (the whole YAML file, checked with `readPhoto`, a wrong block refusing the write and naming it), committed signed «Cuentas (por Ana)» and projected at once; no approval card, as the memory.
- [x] Every chat agent with a slug and a record in our record store gets them, and the format in its system prompt (`photoFormat`, shared with the runner's `photoGuide`); it proposes a photo before making one.
- [ ] Tried with a real model: nothing in CI or on this machine runs one.

**PR 3, proposals answered like decisions** (decision 8)
- [x] `record/photo.ts`: `propuesta` (`motivo`, `bloque`) and `descartadas` read beside the blocks; a proposal it can't draw, already declined, already there or past 12 blocks is skipped with index -1; `answerProposal` edits the file keeping the agent's comments; the agents' format and guide say how to propose; vitest.
- [x] Migration `agent_photos.proposal`, projected by the sync and by `photo_write`; pgTAP: read as the photo is, written only by the engine.
- [x] Engine: `POST /agents/:id/photo/proposal` (`title`, `answer` add or decline), for whoever may talk to the agent, into the record on either host (`recordRepoOf`); `photo_write` takes a photo that is only a proposal; tests.
- [x] App: the proposal as a deck card (the block drawn, «Ahora no» and «Añadir», no swipe, no undo, a tap opens the agent's page) and under «Su foto» (`ProposalView`); jest.
- [x] Tried on the beta with a real model (2026-12-21).

**PR 4, Empresa: «Cómo va cada área»**
- [x] `listAgentPhotos`; `components/photo/AreaGoals.tsx`: each agent's first goal, one row with its ghost, value, a small line against its path and its verdict; a tap opens the agent. Under the organisation's name on Empresa, only when some agent keeps a goal; it leaves Empresa for Equipo's cards ([empresa-equipo-decision.md](empresa-equipo-decision.md), decision 1).

**PR 5, the widgets a swipe away, and changed right there** (Álvaro, 2026-12-17: «in the phone, I have no way to see all of the widgets»). People call them **Widgets** in the app from now on (it was «Metas y datos»); the file, the tools and the code keep `foto`. It replaces decision 6 on where they show, and agent-sheet.md decision 7's «row of the sheet» as the only way in on a phone.
- [x] On a phone the chat and the widgets are two sides of one screen (`SwapPanes`): a swipe right swaps them, from either, round and round, and so does the chart icon on the header, since nobody discovers a swipe alone. On a message a swipe right already replies: it still does up to 150 points, and carried further it goes to the widgets. The agent's old page (`/agente/<id>`) opens the chat on that side.
- [x] Held (clicked on a desktop), a widget offers «Pedir un cambio», in the person's own words, and «Archivar». «+» asks for a new one, which shows being made until the agent answers. Both are messages in the agent's chat (`widgetAsks.ts`): nothing new to store, and the chat keeps what was asked.
- [x] Archived blocks stay whole in the file, under `archivados`, and come back from «Archivados»: `POST /agents/:id/photo/block`, whoever may talk to the agent, as with a proposal. The agent is told to leave them there, can't propose one again, and a `photo_write` that drops one is refused.
- [x] A proposal comes first among the widgets, with «Añadir» and «Ahora no»; while one waits, the chat carries a bar over the box that goes to it. The bar is the app's, drawn from the proposal, rather than a message of the agent's: it can't go stale, and a run that proposes doesn't push a second notification.
- [x] On a desktop the chat is the wider column by default (55 %); widths remembered from before start again.

**Kept alive** (Álvaro, 2026-12-17: Dirección's weekly review also checks for missing or stale dashboards). `apps/engine/src/widgetCare.ts` says what an agent's widgets need, from `agent_photos`: the first one, a refresh (over seven days old), a second one, or a tidy-up (ten or more); nothing while a proposal waits for a person.
- [x] A run's prompt says it, so an agent on our runner fixes it in its next run without anyone asking.
- [x] The weekly review reads it of the whole team: it names an agent that worked and still hasn't, what a chat-only agent would show, and keeps its own. It can't bring another agent in (a review runs as nobody), so it tells people rather than the agent.
- [x] What people do with them is counted (`usage.ts`: seen, answered, asked for, put away), never which widget or what was asked.

**Later, when an agent needs them**: funnel, calendar, list with images, map (bars, a table and cohorts came with [sede-and-trays.md](sede-and-trays.md), PR 4); and the blocks a person acts on (an OK on a post, moving an organiser), stored as answers the agent reads, as decisions are. A proposal counted in the Decisiones tab's badge, and a «Más tarde» that lasts past the screen, when people miss them.
