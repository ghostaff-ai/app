# Widgets that tell more: what is inside each tile

**Priority:** medium — Jaime finds what the tiles show poor, the last run's and the lists above all
**Gate:** none
**Next:** see it on the beta with real agents once they have written the new keys; then the three kinds of `panel-salud` take the same finish, and this moves to done.

Jaime, 2026-12-30: «siento que los widgets siguen luciendo antiguos… donde pone lo que ha hecho la última ejecución, la lista de titulares, o la lista de cosas pendientes… haz los widgets 20-30 veces más bonitos y a la par complejos». [widget-look.md](widget-look.md) gave the tiles their grid, sizes, colours and editing; this is what each one draws inside. He chose from a mock-up (a picture, not in the repo) of every kind redrawn, and said to build all of it.

## What failed

- «Titulares» was three sentences under three equal labels, and a list a dot, a title and a detail: a note, not a widget.
- The limit was the data, not only the drawing: a block had no headline, no numbers of what was done, no date, nobody asking, no progress. Nothing said when the agent last worked or what waits for you.

## Decisions (Jaime, 2026-12-30)

1. **Redraw every kind and give the agents more to say**, not only a restyle («lánzate a por todo»).
2. **Every new key is optional.** A block without them draws as it did, and installed apps ignore them.
3. **What Ghostaff already knows, the agent doesn't write** (my call): when the agent last worked and for how long, how its last runs went, when it next starts and how many decisions wait for the person come from the database, not from the photo.

## Approaches

1. **Only redraw**, with the data there was. Less to build, but three sentences stay three sentences.
2. **Redraw and add optional keys to the blocks** (chosen). Touches the record's format, the agents' prompt and the app.
3. **New kinds beside the old ones** («ejecucion», «pendientes»). Rejected: two kinds for the same thing, and every photo already written would stay as it is.

## What each kind gained

| Kind | New keys in `foto.yaml` | What the tile draws with them |
|---|---|---|
| titulares | `titular`, `cifras` (up to 3: `valor`, `etiqueta`, `tono: bien \| normal \| atencion`) | Named «Última ejecución». The headline large, its figures in cells, the three lines, and from Ghostaff: when it ended and how long it took (or that the last one failed), what waits for you (orange), a mark per run of the last seven, when it next starts |
| lista | per item `fecha`, `pide`, `avance: [hechos, total]` | Done of total in segments; what waits for a person set apart with who asks; the rest by due day, what is late in red; what is done counted, not listed |
| meta | none | The path also draws where it ends at this pace; large, what it gains a day against what it needs, and the forecast |
| cifra | `historia` | Its history small under the number |
| serie | `anterior` (one value per point) | The period before, dashed behind, and the change against it; the first and last labels |
| barras | none | A marked bar's value over it and the line of the mean |
| tabla | `barra`, `cambio` (a column's name each, its cells numbers) | A ranking, ordered by the figure: place, name, bar, figure, ▲▼ |
| cohortes | `nota` | Each number in its cell of the heat map, and the note beside the title |

## Where it is

- The keys and their strict reading: `packages/shared/src/blocks.ts`, `record/blocks.ts` (`blockTypesFormat` tells every agent). A goal's pace: `goalPace` in `photo.ts`. When a cron line next starts, Madrid time: `nextStart` in `schedule.ts`. The agent's last runs however they ended: `listEndedRuns`.
- The tiles: `apps/mobile/components/photo/widget/`, a file per kind (`HeadlinesBody`, `ListBody`, `GoalBody`, `DataBody`), their parts in `kit.tsx` and `charts.tsx`, their words in `lib/widgetWords.ts`. What the page knows reaches them through `WidgetAroundProvider` (`AgentPage` → `Widgets`).
- A stored block whose extra can't be drawn from (an engine newer than the app) loses that extra in `drawableBlock`, not the block.
- The widget opened whole (`PhotoView`) shows the headline, the figures and each item's date, who asks and progress as words.

## Left out

- A widget the agents are nudged to rewrite: they learn the keys from their prompt and write them as they refresh their photo. If old photos stay plain for long, add a need to `widgetCare.ts`, as `unstyled` did for the look.
- `panel-salud`'s three kinds (anillos, desglose, fases), not merged when this was built.
- Numbers of four digits are written without a dot («6300») by `formatNumber`, as before: Spanish groups from five.
