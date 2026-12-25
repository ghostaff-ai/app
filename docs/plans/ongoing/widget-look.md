# Widgets that look like iOS's, and that people arrange themselves

**Priority:** medium — Jaime finds the widgets flat and ugly, and with many of them can't find what matters
**Gate:** none
**Next:** once the agents have filled their `aspecto` and the team has used it, move this plan to done.

Jaime, 2026-12-19: «necesito que los widget tengan más profundidad, cópiate de los widget de iOS y hazlo más molones, más editables, más movibles… tienen que tener más estilo y ser más guapos». Asked what fails today: «me parecen planos y feos, me cuesta encontrar lo importante con tantos, me gustaría poder cambiar de gráficos sabiendo los datos y de colores y de títulos». It builds on [agent-photo.md](agent-photo.md): the blocks, the file, the proposal and PR 5's «Widgets» side stay as they are.

The mockups he chose from are pictures, not in the repo: three directions (A, iOS grid; B, colour-filled tiles; C, what matters first with a stack), then three mixes of A and B. He picked **AB3**: A's grid and sizes, B's colour, and each widget's style chosen per widget.

## What fails today

- Every widget is a full-width white card, one under another (`components/photo/PhotoView.tsx`), so ten of them read as one long list with nothing standing out.
- The agent decides the order. A person can only ask for a change in words or archive (`WidgetSheet.tsx`).
- Nothing about how a widget looks can be chosen: not its size, colour, chart or title.

## Decisions (Jaime, 2026-12-19)

1. **AB3: an iOS grid with colour, and a style per widget.** Two columns on a phone, three sizes: small (1×1, square), medium (2×1) and large (2×2). Each widget has one of three styles:
   - **Claro**: white card, its colour as an accent (icon, chart, change).
   - **Tinte**: a soft wash of its colour fading to the card.
   - **Color**: filled with a gradient of its colour, white text and a soft glow, like iOS's Weather or Fitness.
2. **The agent sets each widget's look by default**; a person changes it on top. «Tiene que el agente generarlo con un estilo por defecto». When it adds a block, the agent says its size, style, colour, chart and whether it is pinned.
3. **One arrangement for the whole team** (option 1 of three, below). It is kept in the record, like everything agents work on (invariant 4), with history and signed commits, and the agent reads it, so it learns what people prefer («le gusta en barras»).
4. **What a person changes alone, at once, without the agent**: title, style, colour, chart (only among those its data can draw), size, order, pinned, archived. **What still goes to the agent in words**, as today: other data, another period, a new widget.
5. **Pinned widgets come first.** That is the answer to «con tantos no encuentro lo importante»: what is pinned sits at the top, and by default in Color.

## Approaches

Where a person's changes are kept was the open question; Jaime chose the first.

1. **In the record, shared by the team** (chosen). The agent's defaults go in its `foto.yaml`; people's changes are written by the engine, signed, and the agent can't overwrite them.
2. **In the database, per person.** Instant and safe from the agent. But it sits outside the record (invariant 4), the agent never sees it, it breaks when a title changes, and two people talking about «the big widget on top» would see different things.
3. **Agent's defaults in the file, people's changes in the database.** The complexity of both, with no advantage over 1.

**Refinement of 1, my call:** people's changes go in a **file of their own**, `agentes/<slug>/foto-ajustes.yaml`, not inside `foto.yaml`. Runner agents push the record directly, so the engine can't check what they write: inside `foto.yaml`, a run rewriting the file would wipe a person's choices. A file of its own is protected by path, the way `plan/` already is: the record's hook refuses it to every agent (`apps/engine/src/recordHook.ts`), `photo_write` only writes `foto.yaml`, and only the engine commits it, for people. The agent reads it with its photo.

**On a record kept on GitHub (Órdago's) there is no hook**, and the runner's guard has no path rules, so there the prompt alone would protect the file. Not enough for the anti-goal, so (my recommendation, Jaime 2026-12-19: «sigue tus recomendaciones») **the sync puts it back**: the engine is the file's only rightful writer, so whenever the sync finds `foto-ajustes.yaml` with a blob other than the one the engine last wrote (kept on `agent_photos`), it commits the engine's last version back, «foto: Ghostaff restaura los ajustes de <agente>», and projects that. It works the same on both hosts, whoever pushed.

## The files

The agent's defaults, a new optional `aspecto` on each block of `foto.yaml` (and on `propuesta.bloque`). Every key is optional; what is missing falls back to the app's default for that kind.

```yaml
bloques:
  - tipo: meta
    titulo: Descargas en marzo
    # …the block's data, as today…
    aspecto:
      tamano: grande        # pequeno | mediano | grande
      estilo: color         # claro | tinte | color
      color: violeta        # violeta | azul | turquesa | rosa | celeste | tinta
      grafico: anillo       # one of the charts its kind allows (below)
      fijado: true
```

People's changes, written only by Ghostaff:

```yaml
# agentes/organico/foto-ajustes.yaml — lo escribe Ghostaff cuando alguien del equipo cambia un widget
orden:
  - { tipo: meta, titulo: Descargas en marzo }
  - { tipo: cifra, titulo: Seguidores TikTok }
  - { tipo: barras, titulo: Mejor hora para publicar }
widgets:
  - { tipo: cifra, titulo: Seguidores TikTok, nombre: TikTok, estilo: color, color: rosa, tamano: pequeno }
  - { tipo: barras, titulo: Mejor hora para publicar, grafico: horizontales }
```

- **Keyed by the block's kind and the agent's title** (`tipo` + `titulo`), the same pair archiving already uses (`BlockRef`): two blocks may share a title (a figure and its series), and every headlines block is «Titulares». My call. A person's title is `nombre`, so it never clashes with the key; it is what is drawn. The agent keeps writing its own title, so its refreshes still match. If the agent renames a block, its adjustments stop applying; the agent is told to keep the titles of blocks that have them.
- **What wins:** a person's value, then the agent's `aspecto`, then the app's default for the kind.
- **Order:** pinned first, then the rest. Within each, the titles in `orden`, then those not in it in the agent's order. A new widget therefore shows up at the end of its group until someone moves it.
- **«Restablecer»** on a widget deletes its entry; dropping a title from `widgets` and `orden` is all it takes.
- An entry for a title that no longer exists is ignored on read and dropped on the next write.

## Charts each kind can switch to

Only charts its data can draw are offered; the rest show greyed out.

| Kind | Charts | Smallest size |
|---|---|---|
| meta | camino (today's), anillo, barra de progreso, cifra | pequeño (anillo, cifra) |
| cifra | cifra | pequeño |
| serie | líneas, barras, área, cifra (its last value and the change against the one before) | pequeño (cifra, or líneas as a sparkline) |
| barras | barras, horizontales | mediano |
| cohortes | líneas, mapa de calor | mediano |
| tabla | tabla | mediano |
| lista | lista (its size says how many items show) | mediano |
| titulares | titulares | mediano |

A size a kind can't take isn't offered either.

**`aspecto.grafico` replaces a series' `forma`**, my call: one field for the chart, whatever the kind. `forma: barras` is still read, as `grafico: barras` when there is no `grafico`, so files written before keep drawing the same; agents are told to write `grafico` from now on.

**Widgets with no `aspecto`** (every one on the day this ships) get a default per kind designed to look good on its own: a goal large, in Color and pinned when it is the agent's first; a figure small in Claro; a series medium; a list, table, cohorts and headlines medium. Agents also give their existing blocks an `aspecto` once: `widgetCare.ts` says so while any block lacks one, so the next run of each agent does it. My call: neither alone fixes «planos y feos» for everyone soon enough.

**«First goal» elsewhere follows the widgets' order**, my call: Equipo's card (`TeamCards.tsx`) and «Cómo va cada área» (`AreaGoals.tsx`) show the first goal in the order people see, pinned first, with the person's `nombre`. The projection they read carries the adjustments too.

## Colour

The app keeps orange for «te espera», green for earned autonomy and red for errors ([app-design.md](app-design.md), decision 21). Widgets get **a palette of their own without them**: violeta, azul, turquesa, rosa, celeste and tinta, each with values for light and dark, for the three styles (accent, wash, gradient). A goal's verdict keeps its own colours, in its pill, whatever the widget's colour.

## How it is edited

- **«Editar»** on the widgets' header (and «Editar widgets» on a held widget) starts edit mode, as iOS's: the widgets wobble, a drag reorders them, «–» archives. The drag starts at once, with no hold first (Jaime, 2026-12-25: with the hold it seemed not to work), and the others make room as it goes; a finger on a widget no longer scrolls the page, which scrolls from beside them and by itself when one is carried to its edge. Each drop saves the order; «Listo» ends it.
- **A tap on a widget in edit mode** opens its sheet: a live preview, then Título, Estilo (three swatches showing the widget itself), Color, Gráfico, Tamaño, Fijar, and «Restablecer». At the top, «Pedir a <agente>…» opens today's change in words. Closing the sheet saves once.
- **A tap outside edit mode opens the widget whole** (my recommendation, as on iOS): a tile shows what fits its size (a list its first items, a table its first rows, a series its last stretch), and the tap opens a sheet with all of its data, drawn as today's full card, with «Editar widget» at its foot. Nothing a person sees today is lost.
- **Outside edit mode** a held widget keeps today's menu (Pedir un cambio, Archivar), with «Editar widget» added.
- **Who may:** whoever may talk to the agent, as with archiving today.
- **Saving:** the app shows the change at once and the engine commits it behind, signed «foto: Ana cambia «TikTok» (Orgánico)» or «foto: Ana ordena los widgets (Orgánico)». If the commit fails, the widget goes back and says why.
- On a desktop it is the same, with the mouse.

## What the agent is told

In `photoFormat` (chat agents) and `photoGuide` (runner agents):
- `aspecto` and its values; to give it to each new block.
- **Restraint, my call:** pin and colour-fill only what matters most, one or two widgets; the rest in Claro. Otherwise it turns into a rainbow, the one risk of AB3 Jaime saw.
- `foto-ajustes.yaml` is what people chose: it reads it with its photo (`photo_view` shows both files), never changes it, and keeps the titles of blocks that have entries there.

## Goals, non-goals, anti-goals

- **Goals:** widgets that look good on their own; what matters found at a glance; a person arranges and restyles them without waiting for the agent.
- **Non-goals:** a layout per person; iOS home-screen widgets ([app-design.md](app-design.md), decision 16, later); new block kinds; changing a widget's data from the sheet (that stays the agent's).
- **Anti-goals:** a rainbow of filled tiles where nothing stands out; an agent run silently undoing what a person set; a chart that misrepresents its data (hence only the compatible ones).

## Constraints

- Invariant 4: the app reads the database, never the record. The sync projects `foto-ajustes.yaml` beside the photo (a new column on `agent_photos`), read again when either file's blob changes; the engine projects it at once when it commits one.
- Apps already installed: the extra `aspecto` on a block and the new column must not break them. Today's builds ignore unknown keys; check `photoForOlderApps` still holds.
- Decisiones' proposal card and blocks inside messages and decisions are not widgets: they keep today's look. The proposal under «Widgets» is drawn with its `aspecto`.
- Drag to reorder: `react-native-reanimated` is installed, `react-native-gesture-handler` isn't. A new native dependency needs a new build for the stores; the builder decides whether reanimated with React Native's own responder is enough.
- Counted in `usage.ts` like the rest: how often a widget is restyled, reordered or pinned, never which widget or what was set.

## Left to the builder

- The exact gradients, washes and dark-mode values of the six colours, and the grid on a wide desktop pane (two columns, or more).
- How many widgets may be pinned (I'd cap it at three).
- How the record's hook and the runner's guard name the new file, and the endpoint's shape (next to `POST /agents/:id/photo/block`).
- How the work splits into PRs: likely (1) the files, their reading, the engine endpoint, the hook and the agent's prompt; (2) the new look and the grid; (3) edit mode and the sheet.

## Tasks

Two deliveries, both landed with `pnpm pr:land`: PR 1 (shared, engine, database), then PR 2 (the app). PR 2 was meant as a Visual push, but it also touches `lib/team/card.ts` and `packages/shared/src/errors.ts` (a refusal without an accent, «ya hay 3 widgets fijados…», was shown as the generic error), which are outside the Visual paths. Names below are the ones the code uses.

**PR 1, the look in the files, the engine and the database**
- [x] `packages/shared/src/widgets.ts` (pure): `WidgetSize` (`small|medium|large`), `WidgetStyle` (`plain|tint|fill`), `WidgetColor` (`violet|blue|teal|pink|sky|ink`), `WidgetChart` (`path|ring|progress|figure|lines|bars|area|horizontal|heatmap|table|list|headlines`), `BlockLook` (all optional, plus `pinned`), `WidgetSettings` (`order: BlockRef[]`, `widgets: WidgetEntry[]`, an entry a `BlockRef` with `name` and any look key), `chartsFor(kind)`, `sizesFor(kind, chart)`, `MAX_PINNED = 3`, and `arrangeWidgets(blocks, settings): Widget[]` (a widget: block, ref, name, and every look key resolved: person, then agent, then the kind's default; a size the chart can't take moves to the smallest it can; pinned capped at three; pinned first, then `order`, then the agent's order). `Block` gets an optional `look`. Vitest.
- [x] `record/blocks.ts`: `aspecto` read strictly into `look` (Spanish values: `pequeno|mediano|grande`, `claro|tinte|color`, `violeta|azul|turquesa|rosa|celeste|tinta`, `camino|anillo|progreso|cifra|lineas|barras|area|horizontales|calor|tabla|lista|titulares`, `fijado`), a chart or size its kind can't take refused naming the allowed ones; a series' `forma` read as its `look.chart` when there is no `grafico`; the agents' format says it. `record/widgetSettings.ts`: `WIDGET_SETTINGS_FILE`, `widgetSettingsPath(slug)`, `readWidgetSettings(raw)` (lenient: an entry it can't read is dropped), `writeWidgetSettings(s)` (the file, with its header comment), `WidgetChange` (`look` with a patch, `reset`, `order`), `readWidgetChange(body)` and `applyWidgetChange(settings, change, blocks, archived)` (Spanish errors: a chart or size the kind can't take, a fourth pinned, a block that isn't there; entries of blocks gone dropped). Vitest.
- [x] Migration: `agent_photos.settings` (jsonb, `{order, widgets}`) and `settings_sha` (the blob of the file the engine last wrote or adopted). Who reads and writes the row doesn't change. pgTAP.
- [x] Engine: `changeWidgets` in `photo.ts` (reads both files at the head, applies, commits only `foto-ajustes.yaml` signed «foto: Ana cambia «TikTok» (Orgánico)», «ordena los widgets», «restablece», and projects at once with `setSettings`); `POST /agents/:id/photo/settings` for whoever may talk to the agent (409 with the reason on a refusal); `photo_view` shows the settings file after the photo; the store's `photoShas` also gives `settingsSha`, and `setPhotoSettings`. The sync, per agent with a photo: settings file blob equal to `settings_sha`, nothing; `settings_sha` null and a file, adopt it; otherwise commit `writeWidgetSettings(row.settings)` back, «foto: Ghostaff restaura los ajustes de <agente>». The hook denies `agentes/*/foto-ajustes.yaml` to every agent. `widgetCare.ts`: a new need, `unstyled`, the lowest, while a block has no `look`. Tests for each.
- [x] Shared services: `AgentPhoto.settings`, read from the row; `changeWidgets(engine, agentId, change)`. Usage: `widget_edited` (`what`: `look`, `order`, `reset`).

**PR 2, the grid, the tiles and edit mode** (Visual)
- [x] `lib/palette.ts`: `WIDGET_TONES`, per scheme and colour: accent, wash (from, to), fill (from, to) and shadow.
- [x] `components/photo/widget/`: `WidgetTile` (the style frame: Claro, Tinte, Color with its gradient and glow), the compact charts (`Ring`, `Progress`, `Area`, `Horizontal`, `Heatmap`, a figure, a sparkline), and `WidgetGrid` (two columns; small 1×1, medium 2×1, large 2×2).
- [x] `Widgets.tsx`: the grid instead of the list; a tap opens `WidgetDetail` (the block whole, as today's card, with «Editar widget»); «Editar» on the header: wobble, drag to reorder, «–» to archive, «Listo» saves the order once; `WidgetEditSheet` (preview, Título, Estilo, Color, Gráfico, Tamaño, Fijar, Restablecer, «Pedir a <agente>…»), saved on close, shown at once and put back with why on a failure; the held menu gains «Editar widget». Jest.
- [x] Equipo's card (`lib/team/card.ts`) and «Cómo va cada área» take the first goal of `arrangeWidgets`, with its `name`.
- [x] Tried on the web, light and dark, phone and wide (four columns), every kind and style, edit mode and the edit sheet. The drag, on the iOS simulator too (2026-12-25), with React Native's own responder.
