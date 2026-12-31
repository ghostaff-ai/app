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
| titulares | `titular`, `cifras` (up to 3: `valor`, `etiqueta`, `tono: bien \| normal \| atencion`) | Named «Última ejecución». See «The last run as boxes and a thread» below |
| lista | per item `fecha`, `pide`, `avance: [hechos, total]` | Done of total in segments; each thing a box of its own; what waits for a person set apart with who asks; the rest by due day, what is late in red; what is done counted, not listed |
| meta | none | The path also draws where it ends at this pace; large, what it gains a day against what it needs, and the forecast |
| cifra | `historia` | Its history small under the number |
| serie | `anterior` (one value per point) | The period before, dashed behind, and the change against it; the first and last labels |
| barras | none | A marked bar's value over it and the line of the mean |
| tabla | `barra`, `cambio` (a column's name each, its cells numbers) | A ranking, ordered by the figure: place, name, bar, figure, ▲▼ |
| cohortes | `nota` | Each number in its cell of the heat map, and the note beside the title |

## The last run as boxes and a thread (Jaime, 2026-12-31)

Jaime, seeing the first version on the beta with a real agent: «no me gusta… quizás lo deberías separar en cajas: hizo una caja, lo que encontró en otra, cambia en otra… o una secuencia de cajas, una debajo de la otra, con todo lo que ha pasado, como un histórico, como los hilos de los proyectos de Claude». He chose both, from a second mock-up.

- **Hizo, Encontró and Cambia are a box each**, side by side where each would be at least 120 wide (the web, a tablet), one over another on a phone. There, those that fit at two lines each: under a headline, which already says what was found, «Encontró» gives way first. The headline, when the agent wrote one, stands over them.
- **Under them, «Antes»: a box per run before this one**, newest first: when it ended and how long it took, its one sentence (`agent_runs.headline`; «No pudo terminar» or «Terminó sin dejar resumen» without one), the decisions it opened in orange, «falló» in red. They come from the agent's last seven ended runs, so the thread is there without the agent writing anything new. Those that don't fit are counted («y 3 más»).
- **The boxes are no taller than their words**: the runs take the room they leave.
- **Gone from the tile**: the cells of figures and the row of marks per run, which the thread says better. `cifras` are still read and shown in the widget opened whole.
- **A list's things are boxes too**, in a large tile with their detail and who asks under the title.

- **A phone's large tile is a square of 295 inside**: it holds the headline, two boxes and a run, or three boxes and no run. So the widget opened whole shows every run before, under the block (`RunsList`).
- **The run the tile tells is the newest that went well**: one that failed after it is the first of the thread, and the told one is never there twice.

Not done: a tap on a run's box opens the widget, as anywhere on the tile, not that run.

## Where it is

- The keys and their strict reading: `packages/shared/src/blocks.ts`, `record/blocks.ts` (`blockTypesFormat` tells every agent). A goal's pace: `goalPace` in `photo.ts`. When a cron line next starts, Madrid time: `nextStart` in `schedule.ts`. The agent's last runs however they ended: `listEndedRuns`.
- The tiles: `apps/mobile/components/photo/widget/`, a file per kind (`HeadlinesBody`, `ListBody`, `GoalBody`, `DataBody`), their parts in `kit.tsx` and `charts.tsx`, their words in `lib/widgetWords.ts`. What the page knows reaches them through `WidgetAroundProvider` (`AgentPage` → `Widgets`).
- A stored block whose extra can't be drawn from (an engine newer than the app) loses that extra in `drawableBlock`, not the block.
- The widget opened whole (`PhotoView`) shows the headline, the figures and each item's date, who asks and progress as words.

## Left out

- A widget the agents are nudged to rewrite: they learn the keys from their prompt and write them as they refresh their photo. If old photos stay plain for long, add a need to `widgetCare.ts`, as `unstyled` did for the look.
- `panel-salud`'s three kinds (anillos, desglose, fases), not merged when this was built.
- Numbers of four digits are written without a dot («6300») by `formatNumber`, as before: Spanish groups from five.
