# The Sede, an agent's desk, trays and collections: what Órdago's panel did, for every customer

**Priority:** high — Jaime (2026-12-09): «si no es la parte de la UI, ¿qué nos está aportando Ghostaff?»
**Gate:** none
**Next:** Jaime and Álvaro use Ghostaff instead of the panel for these; then the plan is done

Jaime, 2026-12-09, comparing Órdago's panel (`ordago-apps/apps/ordago-panel`) with organisation Órdago on the beta: in Ghostaff he can't see what the agents produce. The panel showed goals, retention, the organisers grouped by stage, graphs; in Ghostaff he enters Producto or Marketing «y lo veo todo muy poco visual». He asked for the comparison and for solutions, saw them drawn ([Ghostaff para Órdago: del panel a Ghostaff](https://claude.ai/artifact/WHaQP7Nya6j4M1ex94mH73): the comparison, «Para cualquier cliente», the desktop and phone screens) and said «vamos a probarlo».

## What the panel did, and what Ghostaff has (walked on 2026-12-09)

| What | In the panel | In Ghostaff before this plan |
|---|---|---|
| 1. The pulse: goals and figures per area | The Sede's «Pulso», each department's header, «Su meta» on each desk | The agent's photo (agent-photo.md), drawn well but two taps behind the chat; on a desktop Equipo was a list of chats. Producto's photo lacked its panel goal (retention at 56 days); Comercial's and Legal's were empty |
| 2. Analysis | Retention by cohort with filters, Adopción (91 features with a trend), Crecimiento, Salud, Mapa | Five block types; the rest arrives as walls of bullets in the chat |
| 3. Reviewing in bulk | Radar: 102 proposals; Comentarios: 139 replies; Redes: a piece waiting for its OK | Nothing: Decisiones said «Nada que decidir». Only one-at-a-time decisions exist |
| 4. Living collections | Organizadores: 142 in six stages, filters, drag between stages; the map; the publisher's calendar | Nothing |
| 5. Talking to an agent | «Hablar con Producto», «Lo que le habéis dicho», autonomy | Better in Ghostaff: the chat, voice notes, @, several people, memory |

**Why it matters:** the panel was code written by hand for Órdago. Ghostaff's worth is giving any company the same without code: each agent says what there is to see, and the app draws it from a fixed catalogue of pieces, the same for everyone (agent-photo.md, decision 1, extended here).

## Decisions (Jaime, 2026-12-09)

1. **Equipo is the Sede.** ~~What waits for you on top («Te esperan N decisiones», one tap to Decisiones), then~~ every agent's card with its goal, a small line of how it got there, and its last word. **No banner on top** (Álvaro, 2026-12-12: «the equipo screen is just for the equipo»): what waits shows in each agent's «Te espera» tag and in Decisiones' badge. On a phone one card under another (as today); on a desktop the same cards three to a row. The desktop's list of chats beside the open chat goes: it reverses desktop-web.md decision 5 and team-board.md decision 6 for Equipo (Conexiones keeps its list).
2. *(On a phone, changed 2026-12-12 by agent-sheet.md, decision 7: no switch and no goal strip; the desk is «Metas y datos» in the agent's sheet, which the chat's header opens.)* **An agent opens as its desk.** On a desktop, its chat route shows its page (photo, what waits, «Últimamente») with the chat beside it, so you never talk to it without seeing how it is doing. On a phone, «Su mesa | Chat» on top of both screens switches between them, and the chat keeps the agent's goal in a strip under that switch; a tap on the strip opens the desk. A tap on a card still opens the chat (team-board.md, decision 4).
3. **The middle tab stays «Decisiones»** (Jaime: «puedes seguir el botón, la tab del medio»). Trays live inside it, beside the one-at-a-time deck: a decision is answered alone, a tray's items in a row.
4. **The ghosts stay**, on the cards, on top of each desk and on the cards in Decisiones.
5. **New customers get the same without code** (Jaime: «¿qué pasa cuando llegan nuevos clientes?»). Ghostaff builds each piece once; an agent chooses which it needs, fills it on each run from its connections, and proposes new ones the way it proposes photo blocks today (a card in Decisiones, «Añadir» / «Ahora no»); a person can also ask for one in its chat. When the catalogue lacks a piece the agent proposes the closest and says what is missing, which tells us what to build next. Agents never write their own pages (agent-photo.md decision 1 stands).
6. **Two new pieces, record-backed like decisions**: a **tray** (items an agent leaves for a person to answer in bulk: «Al embudo» / «Descartar», «Bien así» / a correction) and a **collection** (items in stages a person can move). Both are files the agent keeps in its record; Ghostaff projects them, a person's answer or move is stored in the database at once and written back into the file by the sync, as a decision's answer is; the record wins when both changed.
7. **More blocks**: the photo takes `barras` and `tabla` (already drawn for decisions, decisionBlocks.ts) and a new `cohortes`; and an agent's chat message can carry blocks, so it answers with a chart instead of six bullets.

## The files

### A tray: `agentes/<slug>/bandejas/<nombre>.yaml`

```yaml
# Written by the agent; `respuesta` by Ghostaff when a person answers.
titulo: Radar
explica: Organizadores que encontré y aún no están en el embudo.
acciones:                     # 2 or 3, in the order the buttons show; the first is the yes
  - { id: embudo, etiqueta: Al embudo }
  - { id: descartar, etiqueta: Descartar }
  # pide_nota: true on an action that asks for words («Yo hubiera puesto…»): the app opens the note box
  # and doesn't send it without one.
elementos:
  - id: asesmus-araba         # unique in the file, [a-z0-9-], stable across runs
    titulo: Delegación de Asesmus en Araba
    detalle: Álava · valederos de Asesmus
    texto: Torneos valederos en bares de Amurrio y Llodio, y el Promaster provincial del 17 de octubre.
    enlace: https://www.asesmus.com/torneos
    medios: [gs://bucket/reel.mp4]   # videos and pictures, or an Instagram post, played on the card (card-media.md)
    etiquetas: [Recurrente]
    respuesta:                # written by Ghostaff: never by the agent
      accion: embudo
      nota: Habla con el delegado
      por: Jaime Rubio
      fecha: 2026-12-09T18:02:00+01:00
```

The agent reads `respuesta` on its next run, acts on it (adds the organiser to its collection, learns from a correction) and removes the item from the file. An item with a `respuesta` is not shown to anyone. Limits: 10 trays an agent, 300 items a tray, 600 characters a text, 300 KB a file; an item over them is skipped and named, as a photo block is.

### A collection: `agentes/<slug>/colecciones/<nombre>.yaml`

```yaml
titulo: Organizadores
explica: Quien organiza torneos, por fase.
fases:                        # 2 to 8, in order
  - { id: identificado, nombre: Identificado, explica: Sabemos que organiza }
  - { id: contactado, nombre: Contactado, explica: Le hemos escrito }
  - { id: activo, nombre: Activo, explica: 2 o más jugados en 60 días }
filtros: [provincia, recurrencia]   # keys of `datos` a person can filter by
elementos:
  - id: club-amantes-del-mus
    titulo: Club Amantes del Mus
    fase: activo
    detalle: Madrid
    etiquetas: [Excel, Vino solo]
    cifra: 90 jugados · 1 en marcha
    enlace: https://…
    datos: { provincia: Madrid, recurrencia: recurrente }
    movido:                   # written by Ghostaff when a person moves it
      desde: empezando
      por: Jaime Rubio
      fecha: 2026-12-09T18:05:00+01:00
```

A person moves an item to another stage; the sync writes the new `fase` and `movido`. The agent sees `movido` on its next run, reconciles its own data (for Comercial, `marketing/datos/organizadores.yaml`) and may clear `movido`. Limits: 5 collections an agent, 1,000 items a collection, 600 KB a file.

Each agent writes only its own `bandejas/` and `colecciones/` (the record's hook, as for `foto.yaml`). The formats and how to propose them go into the agents' prompts beside the photo's (`photoGuide`).

## Pull requests

1. **The Sede and the desk** (`feat/sede-desk`): decisions 1–4 on the app only, from the data there is. `TeamList` and the desktop list column for Equipo go; `TeamBoard` lays cards in a grid on a desktop, with `WaitingBanner` (gone since 2026-12-12); the goal on a card gets its sparkline; `components/agent/AgentPage.tsx` (out of `agente/[id].tsx`) stands beside the chat on a desktop, and `agente/[id]` opens the chat there; `AgentSwitch` and `GoalStrip` on a phone.
2. **Trays** (`feat/trays`): `packages/shared/src/record/trays.ts` (read, limits, `writeTrayAnswer` keeping the agent's comments; vitest); migration `tray_items` (org, agent, tray, item, content, answer…, `written_back_at`), `answer_tray_item` security definer (level `talk`), pgTAP; the engine projects them on each sync and writes answers back in the same commit as decisions' (`recordSync.ts`), the hook allows `agentes/<own>/bandejas/`; the prompt guide; the app: trays in Decisiones (a row per tray, then its items one at a time, with the deck's gestures and buttons, a note), counted in the tab's badge.
3. **Collections** (`feat/collections`): the same for `colecciones/` (`collection_items`, `move_collection_item`), drawn on the desk as a board by stage on a desktop and as stages and a list on a phone, with filters.
4. **More blocks** (`feat/more-blocks`): `barras`, `tabla` and a new `cohortes` in the photo; a chat message carries `bloques` drawn by the same pieces.
5. **Órdago adopts them** (`ordago-app/business`): Producto's photo gets its panel goal (retention at 56 days); Comercial keeps `bandejas/radar.yaml` and `colecciones/organizadores.yaml`; Orgánico `bandejas/comentarios.yaml` and `bandejas/piezas.yaml`; each agent without a goal is asked for one. Done when Jaime and Álvaro use Ghostaff instead of the panel for these.

## PR 4, as built (2026-12-09)

- **One catalogue, one reader.** `packages/shared/src/blocks.ts` holds the eight kinds (the photo's five, `bars`, `table` and the new `cohorts`) and `drawableBlocks`, which keeps only what this app can draw of what is stored, so a kind added later is left out by the apps of today instead of crashing them. `record/blocks.ts` reads the Spanish the agents write, for a photo's `bloques`, a decision's and a message's alike; the prompt text for each kind is written once there (`blockTypesFormat`).
- **`cohortes`**: `titulo`, `unidad`, `periodo` (mes, semana), `destacar` and `filas`, each a `cohorte` and its `valores` by period since it started, oldest cohort first; up to 12 cohorts of 24 periods. Drawn as one line each, the highlighted one (the newest when none is named) in the accent with its last value on top, the rest muted, and the labels of the highlighted and of the oldest at their ends. Decisions take it too (same reader; written into Órdago's `por-decidir/README.md`).
- **The photo, kept working for older apps.** The apps built before this PR draw `agent_photos.blocks` and `.proposal` without checking the kind and would crash on a new one. So the engine writes the whole photo to two new columns, `drawn_blocks` and `drawn_proposal`, which the app now reads, and keeps in the old two every new kind as a list that names it and asks to update the app (`photoForOlderApps`). A trigger keeps the new two in step with the old two while the engine deployed before the migration still runs (it writes only the old two); with the new engine it changes nothing. The old two and the trigger go once no supported build reads them, after `ask_about_proposal` and `markProposalOrigin` move to `drawn_proposal`.
- **Blocks in a chat message**: a `blocks` part (`{ type: 'blocks', blocks }`, up to 4), drawn inside the agent's bubble by the same pieces, sunk into it, the bubble at its full width. Older apps skip a part they don't know; the message's text still says the conclusion. The chat agent draws with a tool, `dibujar` (`apps/engine/src/messageBlocks.ts`), the way it offers quick answers, not with a fenced block in its text: the call is checked whole before anything shows, a wrong block goes back to the model to fix while it writes, and the streamed text never shows half a fence. Once per message; its prompt says to draw numbers that read better as a chart, with the conclusion in one sentence of text. An agent reads what it drew earlier as its titles.
- **Later: a runner agent's final report with blocks.** Runner agents already make a picture or a PDF of what doesn't fit (`runOutboxLines`). Blocks in their last message would be a fenced `bloques` the engine parses in `reportRun`: a second way in for the same thing, to build when an agent's report needs a chart a person can read in the app rather than an image.

## Tasks

- [x] PR 1, the Sede and the desk (`feat/sede-desk`). On a desktop a chat now has a back arrow to the Sede; an agent's ghost in its own chat opens its desk in the chat's place on a phone and is only a picture on a desktop (since 2026-12-12 the chat's header and its ghost there open its sheet: agent-sheet.md, decision 7)
- [x] PR 2, trays (`feat/trays`). As built:
  - **Tables** `trays` (one per file: title, explanation, actions, skipped items with why, the blob read, an error that keeps the last good items) and `tray_items` (one per waiting item: content, answer, note, who, when, `written_back_at`); read by whoever may see the agent, written only by the engine. `answer_tray_item(item, action, note)` needs level `talk` and refuses an item already answered, gone, or an action the tray lacks; `unanswer_tray_item(item)` only by who answered, until it is written back. Both classified `never` in settings.ts. pgTAP `trays.test.sql`.
  - **The sync** (`apps/engine/src/trays.ts`, `projectTrays`) reads a file again only when its blob changed or an answer waits; an item gone from the file, or answered in it, leaves the table (the record wins, and an app answer to it is dropped with a line in the summary); an answer whose action the agent removed, or an item the agent cleared and keeps asking, waits again. Answers go into the decisions' write-back commit (`bandejas: respuestas desde Ghostaff (comercial/radar)`), `respuesta.fecha` with Madrid's offset. Past ten trays an agent, those it already has keep their place and a new file past them is not read, so a new file never takes a tray people use, nor its answers. An answer goes into the file only if the row still holds that same answer (`answered_at`).
  - **Chat agents** get `tray_view` and `tray_write` beside their photo's tools (`trayLines`); a write that would drop an answer or forge one is refused, and a tray too big to read back whole in a chat turn (past ~12 KB) is changed only by its runs. Runner agents get `trayGuide`.
  - **The app**: in Decisiones the deck comes first, in focus, as before; when no card waits, a row per tray with items (ghost, title, agent, count), and «Nada que decidir» only when there are no items either. A tray opens on `bandeja/[id]`: its items one at a time, drawn as a decision is since 2027-01-01 ([decision-card-colours.md](decision-card-colours.md), decision 6), the yes first and swiping right, the second under it and swiping left, then the third if there is one, an optional note, «Deshacer» while it isn't written back; on a computer the keys 1–3, ← → and Z. The Decisiones tab's badge and the sidebar count the items (`countTrayItems`, a count with no items read).
- [x] PR 3, collections (`feat/collections`). As built:
  - **Tables** `collections` (one per file: title, explanation, stages, filters, skipped items with why, the blob read, an error that keeps the last good items) and `collection_items` (one per item: its stage in the file, content, and a person's move: `moved_to`, `moved_from`, who, when, `written_back_at`); read by whoever may see the agent, written only by the engine. `move_collection_item(item, to_stage)` needs level `talk` and refuses a stage the collection lacks; moving an item back to the file's stage takes the move away, which is the app's «Deshacer» (no separate undo function). Classified `never` in settings.ts. pgTAP `collections.test.sql`.
  - **The sync** (`apps/engine/src/collections.ts`, `projectCollections`) reads a file again only when its blob changed or a move waits. A waiting move is written as the new `fase` and `movido: { desde, por, fecha }` in the same write-back commit as decisions' and trays' (`colecciones: movimientos desde Ghostaff (comercial/organizadores)`), and only if the item is still in the stage it was moved from: when the agent changed it since, or the stage or the item is gone, the move is dropped with a line in the summary (the record wins). Once the file has it, the move is cleared and the file's stage shows. The engine marks a move written through `mark_collection_moves_written` (service role only), under the row's lock: a move made again, or taken back, while the sync wrote is set against the stage the file has now, so it isn't taken for the agent's, and the collection is read again on the next sync. Past five collections an agent, those it already has keep their place.
  - **Agents**: runner agents get `collectionGuide`, chat agents `collection_view` and `collection_write` (`collectionLines`); either may change an item's `fase` and clear a `movido` it has dealt with, never write one. The hook allows only `agentes/<own>/colecciones/`.
  - **The app**: on the agent's desk, after what waits and before «Últimamente», each collection: on a desktop a board (a column per stage with its count, cards with title, detail, figure, tags and who moved it); on a phone the stages as chips with counts and the chosen stage's list; chips for each declared filter with more than one value. A tap on a card opens «Mover a…» (and «Abrir enlace») for whoever may talk to the agent; the move shows at once, with «Deshacer». A stage shows 30 items, then «Ver más». No drag on the desktop.
- [x] PR 4, more blocks and blocks in a chat message: `barras`, `tabla` and `cohortes` in the photo, on a decision and in a chat message, one reader for the three (`record/blocks.ts`); a chat agent draws with `dibujar`; not yet seen on a phone
- [x] PR 5, Órdago's agents keep them (`ordago-app/business`, 06fcfd0..c9475a1 on main, 2026-12-09). As built:
  - **Renderings, not a second record.** Each tray and collection is written by a script from the data the agent and the panel already keep, and the script first carries back what a person answered or moved in Ghostaff, signed («Jaime Rubio, 2026-12-09 (Ghostaff: …)»). The agent runs it at the start and at the end of every run (business `AGENTS.md` § Trays and collections; on a rebase conflict in a rendering, keep ours and run it again). `scripts/ghostaff-listas.py` holds Ghostaff's format and limits (lengths counted as JavaScript does, answers read as YAML 1.2 text) and a line editor that changes an entry without rewriting files people also edit; unit-tested.
  - **Comercial** (`marketing/scripts/comercial-ghostaff.py`, from `marketing/datos/organizadores.yaml` and the view `agentes.organizadores`): `bandejas/radar.yaml`, 102 found and not yet in the funnel, «Al embudo» / «Descartar»; `colecciones/organizadores.yaml`, the panel's 142 by stage (identificado, contactado, conversación, solo publica, sin jugar, empezando, repite, dijo no), filters provincia and recurrencia. A move to a manual stage goes to the file; an account's stage comes from its tournaments, so only «Solo publica» is taken for one; a move that can't be written keeps its `movido` and is tried again.
  - **Orgánico** (`marketing/scripts/organico-ghostaff.py`): `bandejas/comentarios.yaml` (139 replies to review, «Bien así» / «Yo hubiera puesto…», which feeds the tone guide), `bandejas/sugeridos.yaml` (comments to post elsewhere) and `bandejas/piezas.yaml` (pieces waiting for an OK, «Que salga» / «Que no salga», written into the publisher's `aprobaciones.json` under a generation match). Both lists left its photo.
  - **Producto** (`producto/scripts/producto-foto.py`, Mondays, the panel's queries): the 56-day retention goal as a `cifra` (16.0 %, goal 6 % by 01/02/2027) and two `cohortes` (players, cold signups). A `cifra`, not a `meta`: the goal sits below the base on purpose and `goalVerdict` would read it as one going down.
  - **Goals**: an agent without one proposes it through its photo's `propuesta`, by instruction (business `AGENTS.md` § Goals); Legal proposes when it next runs (15 January) or is talked to.
  - **Comercial's proposal didn't show** because its `motivo` passed 200 characters: stored in `agent_photos.skipped`, hidden by the app, and never told to the agent. Orgánico's photo had the same (a `detalle` past 200). Fixed in the record; on beta Álvaro accepted Comercial's proposal right after. Ghostaff's side, the limit in the guides and a runner told what was skipped: #228 and #241.
  - **Seen on beta**: four trays and 243 items, the collection with its 142 by stage, the three photos; nothing skipped. Not yet seen: an answer or a move made in the app coming back through the scripts (tested locally against Ghostaff's own writers).
  - **Open**: the funnel has no Activo/Parado (the view has no tournament dates); ~~a piece's video is watched in the panel~~ (played on the card since card-media.md); the agent's write to `aprobaciones.json` is not yet proven from its container; a new tray or collection whose first read fails leaves no row (`trays.ts`, `collections.ts` record a failure only on an existing one), so neither the app nor the agent hears of it.
