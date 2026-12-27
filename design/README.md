# Design

Working files for the look of Ghostaff's characters. The decisions so far are in
`docs/plans/` (`gamification.md`, and `ghost-creator.md` for the character creator).

Only the scripts are on `develop` (2026-12-20). The models, renders and concept
pictures they read and write stay out of the repo: in the Ghostaff Drive
(`ghosts/`, its `README.md` says which folder is which step) and, for the
history of each round, on the branch `spike/ghost-retopo`. The concept-picture
script (`concepts.py`) is on that branch too.

## The 3D ghost (Blender)

The ghost the app shows is modelled by a script, not by hand: `design/blender/ghost.py`
builds the body, the arms and the Secretaría's props in Blender, run headless, and writes
the meshes the app loads (`apps/mobile/components/ghost/models/*.json`), plus
`ghost.blend` and `ghost.glb` for opening in Blender or another 3D tool, and preview
renders in `design/blender/renders/`.

```bash
blender -b -P design/blender/ghost.py -- --render
```

Blender 5.2 comes from the workstation setup (homelab `personal/workstation.yml`). The
model has no colours: the glow is the app's own shader. Each prop follows a picture
of it drawn alone (`design/concepts/props-round1/`), which shows its shape far more
clearly than the full character does. Hunyuan3D is not an option for
this: its licence excludes the EU (`docs/plans/ideas/gamification.md`).

**Nothing passes through anything else** (Álvaro, 2026-11-14): a prop held against
the head sits a small gap off it, a hand closes on what it holds without it coming
out the other side, and props never cross one another. Props held in a hand are
built in that arm's frame so they move with it, and an arm holding something to
the body does not fling up on a hop. After changing a model or a pose, check it:

```bash
blender -b -P design/blender/clash.py -- secretaria,redes
```

## Tripo's models

Since 2026-11-15 Álvaro also turns his pictures into 3D with Tripo
(studio.tripo3d.ai, account ghostaff.ai, Pro plan: models made on it are private and
ours to use; one coloured model costs 55 credits). Each ghost and each prop is made
from one picture, exported as GLB and dropped in the Ghostaff Drive; the originals
(about 1.2 million vertices, 50-70 MB each) stay there, in `ghosts/2-tripo/`.
`design/blender/tripo.py` makes the light copies the app loads, in `design/tripo/`:
turned to face the front, 1 unit tall standing on the ground, about 150,000
triangles (60,000 left the collar edges ragged), 2048 px textures. Fine places stay
at full detail (`KEEP` in `tripo.py`: the eyes, and the shirt collars of Finanzas and
Incorporación), because cutting them turned a collar's thin top edge into a fringe of
spikes and the eye rims ragged; those models end up at 200,000 to 520,000 triangles.
Where Tripo's views of a ghost meet on its head, the colour (and its normal map) jumped
in a hard line from front to back; `touchup.py` finds that jump and repaints a band
about 3.5 cm wide round it with colours that run smoothly across (`SEAMS`: where to
look per model, minus the bun and the hands, above Productor's headphones; Redes' beret covers the place).
The objects painted into a whole ghost come out soft, with crooked letters, so
`swap.py` also makes a second copy, `<name>-swap.glb`, with Tripo's own model of each
object (the lone ones assemble.py uses, in the same Drive folder) in its place: same
spot, size and turn, measured from the old object's front face. The old one never
shows next to the new: one held in a hand (calculator, clipboard) or as thin as a
badge is pushed back inside the new one (the fingers in front stay); a worn one with
a different outline (the pocket and its pen) is pressed flat into the body and painted
over in the body's colours round it (Tripo's mesh is in loose pieces, so "round it" is
found by distance). Real letters go on top ("HOLA / Soy Gus", "1.250,00",
"FINANZAS"). Done for Incorporación and Finanzas (`SWAPS`); the app's "Objetos" switch
shows either copy. The ties and collars stay Tripo's.

Where each new object sits can also be set by hand (Álvaro, 2026-11-16) on the
placing page (the Taller; its first tab, "Ver resultado", shows every finished
ghost with the app's own shader, lights and movement, with switches for the
objects, the tone and the smoothing; the models without smoothing come from
`TRIPO_NO_MARKS=1 TRIPO_OUT=<dir> blender -b -P design/blender/tripo.py -- <src>`), a Claude artifact (https://claude.ai/artifact/So36Lc9dohc8gz2i7JDgin):
each ghost as Tripo made it with the new objects where `swap.py` puts them, to move,
turn and size, plus two boxes drawn from the front: fingers that stay in front, and
more of the old object to hide. `placing.py` makes its files (the page serves no
`.glb`, so each model goes as a script holding it in base64); what is saved there is
fetched as JSON and turned into `design/blender/place.json` by `place_from_page.py`,
which `swap.py` reads before its own guess. Finanzas' three objects, placed by hand over the old ones, already hide them, so the old ones stay as they are (`keep_old`; pushing and pressing them away spoilt it). The same page has a second tab,
"Marcar fallos", with all six ghosts: Álvaro paints over flaws, each stroke tagged
line, smudge, spikes or other, with a note, and saved as points in Blender's space
(`marks` in the page's store). Each kind gets its own fix (blend the colours across,
repaint from round it, smooth the shape, look by hand); a kind that keeps coming
back gets a finder of its own, as the head line did. First round (2026-11-16, Finanzas' collar edges and eye
rims, one spot on Incorporación): the roughness was Tripo's normal map, not the
shape, so `tripo.py` flattens the bumps under each stroke (`marks.json`, from the
page's saved marks; `touchup.smooth_marks`). Other tries (more detail kept, the colour blended, the shape
smoothed gently or freely) are made with `TRIPO_FIX` and shown side by side on the
Taller page's "Arreglo de tus marcas" switch. Álvaro picked **Más detalle**
(`detail`, now the default): what he saw as rough was our cutting of triangles
on the collar and round the eyes, so those keep their full detail.

**Lighter copies** (`design/blender/light.py`, 2026-11-16): Tripo's ghosts are a
dense, even mesh with the detail in the shape; an artist would use a simple shell
and put the detail in pictures. `light.py` does that to a built model: the body
cut evenly to N triangles, unwrapped afresh, and the full model's colour, relief
and shine baked onto it (the swapped objects cut to a quarter). Incorporación goes
from 820,000 triangles to 25,000 or 60,000; the file only from 2.2 to about 1.3 MB,
since the pictures are most of it then. On the Taller page's "Peso" switch for him to judge.

**More movement to try** (2026-11-16): the Taller page's "Animación" switch bends
the head (looks round, nods, tilts) and the hands (up and down, or a wave every
6 s, with what they hold moving whole) and swells the chest, all in the vertex
shader with no rig: the hands are found as the body's farthest points to each side
between hem and collar, the neck a little below the eyes. Álvaro picked only
the breathing (2026-11-16); it is in the app's `TripoScene`.

```bash
blender -b -P design/blender/light.py -- design/tripo/incorporacion.glb <out.glb> 25000
```

**Visual tries go to Álvaro, not the bin** (2026-11-16): every attempt at a visual
fix is put in front of him to compare, the ones that look worse included; say
which you'd pick and why, and let him decide.

```bash
blender -b -P design/blender/placing.py -- ~/Downloads/tripo/originals <out>
blender -b -P design/blender/place_from_page.py -- <folder of saved placements>
```
Geometry is Draco-compressed (Blender's own encoder; the app decodes it with three.js's decoder in `apps/mobile/public/draco/`), 0.9 to 2.3 MB a model.

```bash
rclone copy drive-ghostaff:ghosts/2-tripo ~/Downloads/tripo/originals
blender -b -P design/blender/tripo.py -- ~/Downloads/tripo/originals
```

The app lights them with softer reflections than our own ghost (`StudioLight
blur`): sharp, the studio's light panels showed as a white stripe down every head.

The app's `/fantasma` screen shows them with a Tripo / Nuestro switch
(`TripoScene.tsx`). A Tripo model is one solid piece, so it comes alive as a whole,
in the shader: it sways like jelly (the top more than the hem, so what it holds sways
with it), the hem ripples, it breathes, squashes and stretches as it hops, and its
painted eyes blink. `design/blender/eyes.py` finds each model's eyes in its texture
(two dark ovals on the front of the head) and writes `design/tripo/eyes.json`, which
the app reads; a new model needs one run of it. A "Tono" switch tries it darker (A as
Tripo made it, B and C darker).

```bash
blender -b -P design/blender/eyes.py -- base,secretaria,redes,incorporacion,finanzas,productor
```

Since 2026-11-15 (Álvaro: the assembled ones "don't look that good") the app shows
the whole models again, all six (Productor's whole model came on 2026-11-16; Tripo
made it looking along -Y, so `TURN` in `tripo.py` turns it to the front). The arms of
a whole model don't move on their own.

### Where this is going (Álvaro, 2026-11-15: "the best option for long term")

Every agent is assembled from the same parts instead of being one Tripo model each:
Tripo's bare base ghost, cut by Tripo's Segment tool into body and two arms (holes
closed with Fill Parts, Quick Cap), plus each agent's objects, each made alone by
Tripo from a Gemini picture of just that object (`concepts/agents-props-round1/`,
drawn with no text). Blender puts them together per agent: objects held in a hand
hang from that arm, so they move with it; worn ones (collar, scarf, jacket) sit on
the body. Labels and digits (calculator keys, badge, pocket plate) are added in
Blender as real text, since Tripo paints letters crooked. The arms then swing and
the eyes blink in the app as on our own ghost.

Built (2026-11-15) by `design/blender/assemble.py`, then set aside the same day for the
whole models, which look better (see above):

```bash
rclone copy drive-ghostaff:ghosts/2-tripo ~/Downloads/tripo/originals
blender -b -P design/blender/assemble.py -- ~/Downloads/tripo/originals            # all agents
blender -b -P design/blender/assemble.py -- ~/Downloads/tripo/originals try finanzas   # just renders
```

Each agent's arm poses, objects, where they sit and their text are in its `AGENTS`
entry; `FIX` squares up an object Tripo made turned. Worn things are fitted round the
body and pushed out of it, so nothing passes through. Out: `design/tripo/agents/<agent>.glb`
(what the app loads) and a picture of each in `design/tripo/agents/renders/`.

## The character creator's parts: one process (2026-12-20)

Every worn part of the creator goes through the same steps, in one command
(Álvaro, 2026-12-20: «standardize the process of reducing size and cleaning»):

```bash
rclone copy drive-ghostaff:ghosts/2-tripo ~/.cache/ghostaff-tripo   # Tripo's originals, once
design/blender/creator.sh <out dir>                                  # about 26 minutes
FROM=bake design/blender/creator.sh <out dir>                        # again from the bake, assemblies kept
ONLY=<part> PREV=<earlier out dir> design/blender/creator.sh <out dir>  # one part again, 2-3 minutes
design/blender/preview.sh <part> <out dir> [spec.py]                 # one part to look at, under a minute
```

**Faster tries** (Álvaro, 2026-12-21: «is there a way to iterate faster»). Two ways
short of the full run:

- `preview.sh` fits one part on a lighter ghost with no bake (it keeps Tripo's own
  picture, so it looks a little less finished) and writes `<out>/parts/<part>.glb` in
  the creator's frame and form, `<out>/views/<part>.png` and its zone check. A
  `spec.py` with `PROPS = [<a line as in AGENTS['creator']>]` tries other numbers
  without touching `assemble.py`; the line that wins goes into `assemble.py`.
- `ONLY=<part> PREV=<earlier out dir>` runs `creator.sh` for one part: fitted, cut,
  baked and split as in the full run, every other file copied from `PREV`, the body
  and arms not baked again (`light_agent.py` takes `PREV`'s light body,
  `LIGHT_BASE`), and only that part's views and pairs drawn. Its `<out>` is a whole
  out dir, so it can be the next one's `PREV`. Run the full `creator.sh` before
  shipping: a change to the ghost or to a shared function needs every part again.

`design/blender/page_part.py <page dir> <part> <glb> [--label …] [--add]` puts a
part's glb on the creator review page (a Claude artifact: `index.html`,
`versions.json` and `m/<key>.js`) as its version, or `--add` beside the others for
Álvaro to compare, and prints the files to publish and the ones to remove.

It fits every part of `AGENTS['creator']` (in `assemble.py`) on the detailed
ghost and on a light one, cuts and bakes the light pieces (`light_agent.py`),
writes each part alone (`split_parts.py`: `<out>/parts/<part>.glb`, `base.glb`
is the body with its arm nodes), a picture of each on the ghost from four
sides (`part_views.py`: `<out>/views/<part>.png`) and one of every two parts
that can be worn together (`combos.py`: `<out>/pairs/`), and checks every part
stays in its slot's space (`zones.py`, below). Last, `letters.py` writes the letters the agent's
name is written in on the badge and the pocket (`<out>/parts/letters.glb`, one flat mesh per character
of Rubik Bold, the app's font) and `name-tags.json`: each letter's advance and ink as Blender lays text
out, and the two spots, measured from `badge.glb`'s card and `pocket.glb`'s plate (the pocket's turn
read from `assemble.py`). The app lays the name out with it (`apps/mobile/lib/team/nameTag.ts`): in
capitals, navy on the card and dark on the plate, shrunk to fit the width, and a long name of two
words on two tight lines that keep the spot's top and bottom room (Álvaro, 2026-12-20). The font is
read from `apps/mobile/node_modules`, so run `pnpm install` first; a second argument takes another. A bake that comes out blank
stops the run instead of shipping a white ghost; `BAKE_CPU=1` bakes on the
processor when the graphics card's memory is taken.

To add a part, follow «Adding a new object» below.

## Adding a new object (2026-12-20)

From an idea to a part in the app, the same steps for every object (Álvaro,
2026-12-20: «add more and more objects into these three sections … generating
through an image model, then converting into 3D, then a pass that cleans the
model»). The `add-ghost-part` skill walks an agent through it when Álvaro says
"add a straw hat" or "suggest more hats". The scripts are in `design/parts/`,
need only Python and gcloud, and keep their pictures in `~/.cache/ghostaff-parts/`.

1. **Ideas** (`design/parts/ideas.json`): one entry per idea, with its slot
   (head or body; the neck is the body's since 2026-12-21), its name in the app, the object described for the image
   model, who it suits, how it goes on (below) and a status: `suggested`,
   `picked`, `3d`, `in-app` or `dropped`. Álvaro's own idea is added by hand
   (`"from": "alvaro"`). For more ideas from the machine,
   `python3 design/parts/suggest.py [per slot] [theme]` asks Gemini (on Vertex AI,
   project ghostaff-prod) for new ones that repeat neither the app's parts
   (`public.ghost_parts`) nor any idea already in the list, a dropped one included.
2. **Pictures**: `python3 design/parts/picture.py [ids…]` draws each idea's
   object alone, twice, with Gemini on Vertex AI, sent the beret's and the
   scarf's pictures (Drive `ghosts/1-referencias/objetos/`) as the style: the
   glossy iridescent toy look, on white, three-quarter view, no text. The default
   is `gemini-3.1-flash-image` (about $0.07 a picture); `PARTS_IMAGE_MODEL=gemini-3-pro-image`
   ($0.13) drew the first round's first 23 and looked no better, and its quota let
   about one a minute through. Both answer "busy" after a burst, and the script
   waits; a batch of 50 takes 20-45 minutes. A picture already drawn is skipped.
3. **Álvaro picks**: `python3 design/parts/review_page.py build <dir>`, published
   as a Claude artifact with `db` declared (first round:
   https://claude.ai/artifact/S3ZHZYtxFuhGMjsD1wVvqG). He taps the picture to make in 3D and
   can leave a note; `db_list` of its `picks` collection, saved to a file, then
   `review_page.py apply <file>` marks them `picked` (with the picture) or `dropped`.
4. **3D**: `python3 design/parts/tripo_api.py <id>` sends the picked picture to
   Tripo's API (image to model, `v3.1-20260211`, detailed texture) and writes
   `~/.cache/ghostaff-tripo/<id>.glb` beside the other originals, about $0.25 a
   model. The key is Tripo's API key (platform.tripo3d.ai, API Keys; its credits
   are paid apart from the Studio plan) in Secret Manager, ghostaff-prod, secret
   `tripo-api-key`; without it the script says how to store it. Copy the model to
   Drive `ghosts/2-tripo/` too (Tripo deletes it after 7 days). Mark the idea `3d`.
5. **Square it up**: `blender -b -P design/blender/assemble.py -- ~/.cache/ghostaff-tripo props <id>`
   renders it from the front; if it doesn't face front standing up, add its turn to `FIX`.
6. **One line in `AGENTS['creator']`** (`assemble.py`), with the way it goes on,
   starting from the part most like it:
   - `wear`: wraps the body (`hug` gap, `smooth`, `depth` to thin a thick slab), a
     collar, scarf or jacket; `tie` for something hanging from it, `sleeves` for a
     jacket's or a coat's (split off and hung from the arms, which come out of them),
     `front` for a flat thing on the front only (an apron, the stethoscope), `polish`
     and `flat` to smooth it whole and paint it one colour (the travel pillow). Every
     way of bringing the arms through a garment without sleeves (a waistcoat's
     armholes) or with sleeves made anew round the arms showed ragged edges where the
     arm meets the body, and was taken out (round 14). Lei, bandana, hoodie, cape,
     apron, tool belt, sash, lab coat, stethoscope, travel pillow;
   - `beads`: a string of beads round the neck, each kept round (pearls);
   - `cap`: sits on the crown, its band hugging the head (beret);
     hair is a cap too, sized to the whole head with its fringe above the eyes
     (`hug_to` how much of it hugs, `squash` lower for its width). A rigid hat
     with a brim (hard hat, top hat, propeller cap, mortarboard), or one hugging
     spoilt (crown, visor), takes `rest`:
     it keeps its shape and comes down until it rests on the head, since hugging
     rippled its brim (Tripo closes a hat's underside, which `rest` leaves inside
     the head, unseen); `centre` centres it by a slice of its height (a
     mortarboard by its board, not its tassel), `recolour` paints one colour
     in the look of the rest (the visor's green shade in its band's blue).
     Hair made as a hood (the ponytail) is cut on a slant (`slice`, the
     edge closed) and laid on the head as one even layer (`shell`); hair with
     strands (the pigtails since round 13) skips both, which smoothed them away.
     What hangs from the hair is cut off first and placed on its own (`pieces`:
     hung from the head's side, or `stay`ing where it was on the hair);
     `perch`: rests on the head (bun, party hat, lightbulb, sprout), moved by `shift`
     when its box isn't centred on it (a mug's handle);
     `ears`: headphones, each cup placed (`cups`) and the band rebuilt round the
     head; a headset's microphone arm is kept out of the cups with `cup_min`, moved
     forward with `ahead` and laid round the face with `boom`, its microphone made
     smaller with `thin` and the arm lowered with `drop`;
   - `put`: placed at a point on the front, pushed out of the body (pocket, bow
     tie; a backpack with `back`; `flush` bends a flat thing onto the body, the
     backpack and the apron, which `flatten` makes thinner and `neck_strap` hangs
     from the neck). Things hanging on a cord (camera, medal, glasses, whistle) get a strap round the
     neck in the badge's strap look (`strap`: its height round the back), leaving
     from the two stubs `keep_below` leaves of Tripo's cord, and stand off the chest
     by `gap`; `strap_drape` brings it down evenly from the back of the neck and on
     into each stub the way the stub points (`strap_lead` gives the way when it doesn't);
     `strap_loop` makes it one closed band through a medal's ring, `strap_hinges`
     ties it to a frame's outer corners. Every strap must be one piece whose face
     never turns more than 20 degrees in a step and whose ends go into what it
     holds (`strap_check`, `ends_inside`), or the fit fails;
   - `lanyard`: only the badge, made anew with a strap round the body in Tripo's
     look (`badge_look.py`, which `creator.sh` runs once into `<originals>/badge-look/`);
   - `place`: the 16 numbers the creator page saves when it is moved by hand.
   Any of them can first cut off what can't be worn (`trim`): `keep_below` a
   cord, `keep_above` a hat's chin elastic, `keep_front` a band round the back.
   A backpack or cape sits on the back: `wear` with its `top` and `fit`, checked
   from behind in `views/`.
7. **How light**: its triangles and texture in `light_agent.py`'s `TRIS`; thin
   things (a card, a brim) in `CUT_ONLY`, which keeps Tripo's own picture instead
   of baking; wraps that smear when baked in `NO_SHELL`.
8. **Its slot for the checks**: until its row is in `public.ghost_parts`, give it
   to the run, `PART_SLOTS=<id>=<slot>` (`slots.py`; `combos.py` and `zones.py` stop
   on a part with no slot). Try it first with `preview.sh` (a minute), then
   `ONLY=<id> PREV=<last out>` (2-3 minutes), and the full run last.
9. **Run `PART_SLOTS=<id>=<slot> design/blender/creator.sh <out>`, look at
   `views/<id>.png` and every `pairs/*<id>*.png`** (every two parts that can be worn
   together), and on the creator page if it needs moving by hand. The run fails if
   the part leaves its slot's space (`logs/zones.log`, «Each slot's space» below):
   change the part, never the zones to fit it. Put the pictures in front of
   Álvaro, the bad ones too, with your pick.
10. **Into the app, with no new build** (2026-12-20): the parts are downloaded,
    not bundled, so the app doesn't grow with them.
    `bash scripts/ghost-parts.sh squeeze <out>/parts/<part>.glb` squeezes it for phones
    (geometry quantized and reordered, pictures at most 512 pixels in JPEG; nothing
    the phone must decode, since Draco, meshopt and KTX2 all need WebAssembly,
    which the phone's JavaScript lacks), names the file after its content
    (`<part>-<sha256's first 12>.glb`) in `supabase/storage/ghost-parts/`, draws
    its small picture beside it («The small pictures» below) and prints its row.
    That row goes into `public.ghost_parts` in a migration of its own,
    with its slot, its name in Spanish, its place in the row (`position`) and its
    `picture` and `picture_box`; a changed part is the same: new files, the row's
    `model`, `model_bytes`, `picture` and `picture_box` updated, the old files
    deleted from the folder (but never from the buckets: a
    phone with an older list may still ask for it). Before merging,
    `bash scripts/ghost-parts.sh upload beta` puts the folder into beta's public
    bucket `ghost-parts` (`upload prod` before the release, on a founder's word);
    each deploy checks every file is served (`check`) before its migrations and
    stops if one isn't. Then the app, the screen and the main agent's tool read the row.
    `apps/engine/test/ghostParts.db.test.ts` fails if the rows and the folder
    differ. `letters.glb` and `name-tags.json` stay bundled in
    `apps/mobile/assets/ghosts/parts/`, as does `base.glb`, so a fresh install
    shows a ghost at once: copy them again when the badge, the pocket or the base
    changed (that one needs a new app release). Then to Drive `ghosts/5-creador`, and the idea to `in-app`.

    Squeezed, the first eight parts went from 4.1 MB to 2.3 MB (jacket 1.2 MB →
    0.7, scarf 0.7 → 0.4, the rest 0.13–0.26), with no difference to see side by
    side on the ghost from four sides.

**Size**: parts are downloaded, not bundled (step 10), so new ones don't grow the
app: a squeezed part is 0.13-0.7 MB, fetched only when a ghost wears it.

## The small pictures (2026-12-25)

Wherever an agent is small (cards, chat, Equipo, the deck, the plan) the app draws
a picture, not the live 3D. A dressed agent's is layers stacked in one frame
(`apps/mobile/components/ghost/AgentFace.tsx`): the bare base's picture, bundled
in `apps/mobile/assets/ghosts/parts/` (`base.png`, `base-happy.png` with smiling
eyes, and its box in `stills.json`), then the picture of each part it wears,
downloaded from the bucket beside the model, the head's over the body's. No
combination needs a picture of its own, and a new part needs no new build.

`node scripts/ghost-stills.mjs base` draws the base's and
`node scripts/ghost-stills.mjs <part.glb>...` each part's (`squeeze` runs it for what
it squeezes). Three.js draws them in a headless Chromium with software WebGL
(`--use-angle=swiftshader`; `CHROMIUM=<path>` when it isn't found), the app's own
camera and studio room, the ghost turned and lit as the six ghosts' pictures are:
drawn that way, `secretaria.glb` measures RMSE 0.10 against `secretaria.png`,
against 0.18 in the live scene's own light, which is paler. A part's picture is only
its own pixels, the base drawn first into depth alone, so what the body hides from
the front stays hidden: the backpack has none. Each is cropped to its pixels, with its
box (`[x, y, width, height]`) in the base's frame, where the base fills
`[0, 0, 221, 256]`; a hat's box reaches above, a cape's to the sides. The whole
outfit fits the box it is drawn in, so a tall hat makes the ghost a little smaller,
as the six ghosts' pictures fit their props. The name on a badge or pocket is not in
the picture (it is the agent's own, only the live ghost writes it).

## Each slot's space (2026-12-21)

Two slots, head and body (Álvaro, 2026-12-21: «the neck is also the body»; a third,
the neck, lived two days and made the limits between three spaces fiddly: the cape's
knot filled the neck). One part per slot is worn at once, so any head part must go
with any body part, and they meet at the neck. `zones.py` measures every part
against its slot's space; `creator.sh` and `preview.sh` run it on every part and
stop above `TOLERANCE`:

- **head**: above the top of the neck (`NECK_TOP`, z 0.64 on a ghost 1 tall, just
  above every collar). At most 2% of a head part may reach below it.
- **body**: below it: the neck, the chest and the back. At most 1% of a body part
  may reach above it.

`blender -b -P design/blender/zones.py -- <out>/parts --picture <png>` draws the two
spaces on the ghost (head blue, body green). A part over its tolerance is changed,
never the zones to fit it.

## Light copies by rebuilding or cutting, measured (2026-12-17)

`retopo.py` makes a light copy straight from one of Tripo's originals, in one of
two ways, and bakes the original's colour, relief and shine onto it (as `light.py`):

- `decimate`: the even cut, as before;
- `quadriflow`: a voxel skin closes Tripo's loose pieces, then Blender's QuadriFlow
  lays an even grid of quads over it (what a rig needs to bend cleanly). QuadriFlow
  refuses any edge shorter than 1e-4, which a fine voxel skin always has, so the
  skin's coincident points are welded first.

`compare.py` renders the original and each copy from 8 sides and 2 close-ups (face,
collar) under the same light, and writes a difference picture, a sheet and
`scores.json` (mean difference, and its 98th percentile for small bad spots).

```bash
blender -b -P design/blender/retopo.py -- <original.glb> <out.glb> decimate 8000
blender -b -P design/blender/compare.py -- <dir> <original.glb> cut8k=<out.glb>
```

First run, Finanzas and its three objects (results page:
https://claude.ai/artifact/NiVzRGYckAQZeDoqmtBYzY): **cut + bake at 8,000
triangles, 1.1 MB, is closer to the original than today's 60,000-triangle, 3.2 MB
phone copy**; past 15,000 nothing improves. QuadriFlow's even grid tears the eye
rims and the thin collar until about 58,000 triangles; the bake's reach and
snapping onto the original made no difference, so the cause is the grid's size.
Objects at 1,500 triangles (250-350 KB) look right. Each try takes about 20-35 s
(the bake runs on the GPU).

### Round 2: the base ghost dressed in worn parts (2026-12-17)

The creator takes only worn parts, nothing held in the hands (Álvaro, 2026-12-17:
hand-held objects need hand poses and their own animation). `assemble.py`'s
`creator` entry puts the base ghost and six worn parts (bun, beret, headphones,
collar and tie, scarf, jacket) in one file, each part its own node.

`light_agent.py` makes the light copy part by part, from two assemblies of the
same agent: a fine one to bake from (every part uncut, without Draco) and a light
one whose parts were cut before being fitted and pushed onto the body (a pushed
part can't be cut afterwards). Solid parts are baked; thin ones (collar, scarf,
beret, headphones) smear when baked and keep Tripo's own picture; the jacket is
cut after fitting, or the body shows through.

```bash
O=<originals>; F=<fine dir>; L=<light dir>
ASSEMBLE_DRACO=0 ASSEMBLE_OUT=$F ASSEMBLE_BODY_TRIS=99000000 ASSEMBLE_ARM_TRIS=99000000 ASSEMBLE_PROP_TRIS=99000000 blender -b -P design/blender/assemble.py -- $O creator
ASSEMBLE_DRACO=0 ASSEMBLE_OUT=$L ASSEMBLE_BODY_TRIS=8000 ASSEMBLE_ARM_TRIS=1200 ASSEMBLE_PROP_TRIS=3000 ASSEMBLE_PROP_TRIS_EACH=jacket:12000,scarf:8000,collar-tie:8000,headphones:5000,beret:6000 blender -b -P design/blender/assemble.py -- $O creator
blender -b -P design/blender/light_agent.py -- $F/creator.glb <out.glb> $L/creator.glb
COMPARE_REF_AS_IS=1 COMPARE_ONLY=body,arm_L,arm_R,beret blender -b -P design/blender/compare.py -- <dir> $F/creator.glb light=<out.glb>
```

Result: the base ghost with arms is 0.9 MB; each part adds 0.2-0.8 MB. Placement
still to fix: the headphones sit over the cheeks and the beret low over the eyes.

### Round 3: parts wrap the body, the line on the head gone (2026-12-18)

Álvaro: the parts didn't fit (only the scarf, a bit), and the bare ghost had an
awkward line on its head, like a reflection.

- **Parts hug the body.** `assemble.py`'s `hug` replaces pushing points out of
  the body, which crushed them: in cylinder coordinates round the body, each point
  keeps its angle, height and depth within the part, and the part's inner face
  lands on the body's surface plus a small gap. Collar, scarf and jacket use it;
  the beret (`cap`) hugs only with its band, so its top keeps its shape.
- **Headphones (`ears`)** are made for a narrow, tall head: each cup moves
  sideways onto the head, and the band comes down to rest on top.
- **The jacket keeps its sleeves**, split off as `jacket-sleeve_L` and
  `jacket-sleeve_R` and hung from the arms, so they swing with them; the hands
  come out of the cuffs.
- **The line was a highlight Tripo painted** into the base ghost's colour, with a
  hard edge. `shell.py`'s `soften` smooths the baked colour over the surface (not
  the picture, whose seams would show), except round the eyes. Difference scores
  against Tripo rise from about 1 to about 4 because of it, on purpose.

Same three commands as round 2. Result: base 0.9 MB, jacket with sleeves 1.1 MB,
other parts 0.2-0.4 MB.

Then, after Álvaro's look: `hug` reads its grid between bin centres (a whole bin
moving as one left the jacket and the beret's band stepped); the jacket and its
sleeves keep their shared open edge through the cut (`KEEP_EDGES`), so no crack;
the tie is 2.5 times deeper; worn parts kept with Tripo's picture are drawn from
both sides (inward faces showed as holes in the beret); the headphones are smaller
(0.55); the bun sits as on Secretaría (`perch`). The light assembly takes
`beret:6000`. Run the fine assembly alone with `TMPDIR` on disk: two at once
filled `/tmp` and the export silently dropped every picture.

The scarf then got the jacket's treatment (Álvaro, 2026-12-18: the jacket's
smoothing was "perfect"): `smooth: 8` in its hug, and cut after fitting from the
fine assembly (`NO_SHELL`) at 20,000 triangles. It is 0.7 MB.

### Round 6: the tie hangs whole, the bun small and behind, every version side by side (2026-12-18)

Álvaro: the tie still wasn't good, the bun still not placed as on Secretaría, and he
wanted to see every version of each part.

- **The tie is no longer wrapped.** Wrapped, it creased across its width, and
  deepening it 2.5 times exaggerated those creases. Now the collar alone hugs
  (`smooth: 8`, like the scarf); `untie` gives the tie back the length `wear`
  squashed out of it (`tie_len`), and `drape` hangs it as one strip: `'drape'`
  bends it along the belly, moving each height by the same amount across its
  width; `'rigid'` keeps it straight and tilts it to rest on the belly.
  Smoothing the tie's surface was tried and dropped: it bends the stripes.
- **The bun** is smaller (0.19) and sits behind the crown, to the ghost's left,
  leaning out with the surface, as Secretaría's does (measured on
  `4-app/secretaria.glb`). `perch` takes `lean`: 0 stands it straight up.
- **Tries of a part** are props with `'as': '<part>--<try>'` (agent
  `creator-tries`); `light_agent.py` cuts each like its part.

### Round 7: placing by hand, the jacket's hem, headphones on the head (2026-12-18)

Álvaro kept the shorter tie (`tie_len` 1.25 is now the creator's), and asked for
a way to place the bun himself.

- **Placing by hand.** The page's "Place a part yourself" moves, turns and sizes
  the chosen version of a worn part, and Save writes the change to the page's
  database (`placements/<version key>`: 16 numbers, column by column, glTF axes).
  A prop's `'place': [...]` applies those numbers after its fitting (`placed`).
- **The jacket's hem.** Smoothed wraps ride over the bumps of the ghost's hem,
  which poked through the jacket, seen from below. Below `HEM` (0.42) such a wrap
  is pushed out of the body point by point, once after the hug on the fine body
  and once in `light_agent.py` on the light one (`WRAPPED`), leaving the seam
  with the sleeves alone. Higher up, pushing roughs the shoulders.
- **Headphones** (`ears`): each cup is tilted to lie along the head, which
  narrows going up, then moved in until its cushion sinks 6 mm into it; the band
  rests on the head where it crosses. A lower try (`at` 0.64) is in `creator-tries`.
- Keep the Tripo originals outside the session's scratch folder (e.g.
  `~/.cache/ghostaff-tripo`): it gets cleaned and the build then fails with
  "Please select a file".

## Round 9: things in the hands, on the wrist

To judge held objects against worn ones, `assemble.py` has four `hands-*` agents: the base ghost, arms raised, holding Tripo's phone and notepad, calculator and clipboard, walkie and clapperboard, or the selfie phone, made light like the creator (`light_agent.py` with a light assembly). With no fingers, each object is fixed to the end of an arm and hides it. On the creator page, "In the hands" swaps the base ghost for one of them, and the jacket's sleeves follow the raised arms: each sleeve gets its arm's change from rest. "On the wrist" (watch, beads, sweatband) are shapes drawn on the page, only to see the idea. The page now shows only each part's latest version.

## Round 10: shoulders, raised arms, cups by hand

- **The line where an arm meets the body** (Álvaro: "like a scar"): the arms are their own meshes, baked on their own, so colour and shine jumped there, and the corner between the two surfaces caught the light as a line. Matching the colour (a first try) left the corner; flaring the arm or bending its normals left a lip. Now `fuse.py` makes body and arms one surface for a ghost whose arms are at rest: a voxel remesh of the three, the shoulders rounded (only near the shoulders: lower down a hand nearly touches the body and rounding would web them), cut to the same triangles, baked from the three originals, the normal map flat over the rounded corners (it holds the originals' sharp corner) and the picture unwrapped in wider pieces (many small ones round the arms left specks along their edges). The arms stay as empty nodes, with their wrists for the page, so sleeves and held things still hang from them. A raised arm uncovers the flat socket Tripo cut where the arm hung, so posed agents (`hands-*`) keep their arms apart for now.
- **Raised arms baked black**: the shoulder is found on each copy's own points, so the light assembly's turned arm sat 3 to 6 cm off the original and the bake's rays missed it. `light_agent.py` now drops an arm's shell that is more than 5 mm off and cuts the original instead. Held objects keep their shells.
- **The creator page** no longer turns by itself. The jacket's sleeves sat too low there for a while: the page read each sleeve's position before three.js had worked it out.
- **Headphone cups placed one by one** on the page: each cup moves with its handle as one piece; the band only slides, by a mix of the two cups' moves, so it stays an arch, and bends into each cup over a short stretch above it (blending whole turns along the band put a dip in it). Saved as `placements/<headphones key>-L` and `-R`; `assemble.py`'s `cups` bends it the same way. Álvaro placed the cup on the ghost's left; the right one is its mirror. Tripo's band met the two cups differently and the join on the ghost's left came out bent, so the finished headphones' right half is mirrored onto the left, about the middle of the head (the head sits about 2.5 cm to the ghost's left; mirrored about the world's middle, that cup sank into it). Then (`round_band`) each cup is made 0.85 of its size, about the face on the head, and the band is carried along its own middle line onto an arch that leaves each cup straight up and is round over the top (`rise`: how tall for its width). Álvaro wanted it curved but close to the head, as on a person, and then a clean curve: tracing the head's own outline copied its bumps and read as not credible. So the arch is an ellipse fitted to the head's outline seen from the front, `band_gap` outside it, met by a smooth bend (a cubic curve) rising from each cup's post; and every band point is put on one rounded cross-section, the same all along, so Tripo's lumps don't come along. A free-standing round arch floated, because the head is short above the cups. The headphones are cut from the fine assembly (`NO_SHELL` in `light_agent.py`): bent on the light assembly's few points the clean curve still came out wobbly. `BAKE_CPU=1` bakes on the processor when another program holds the graphics card's memory; out of memory, Cycles bakes white without failing. Bending the band by angle round a centre left kinks where it leaves the cups; carrying it along its line keeps its detail and picture.

## Round 11: the head's second batch (2026-12-21)

Álvaro wanted the head as full as the body (9 parts, the head had 4) and "some hair
on the ghost". Fifteen of his picks were made by Tripo: nine things for the head and
six hairstyles. Fourteen went on (`AGENTS['creator']`); the high ponytail did not:
Tripo made it as a hood with a small face opening, whose rim crossed the ghost's eyes
(about half of each eye hidden), and cutting the front off left ragged flaps with the
tail sticking out at one side. Each try is a spec file for `preview.sh`; the views
are now tall enough for a top hat (`part_views.py`, `preview.py`, `combos.py`).

## Round 12: the head batch fixed, the body's third batch (2026-12-22)

Álvaro's look at the head batch: «crown is weird, specially the part touching the head.
top hat is unbalanced. mortarboard is not properly centered. visor should be all blue
the style of the band and it should go over the head, not the head over the visor.
lightbulb should be smaller and not touching the head, right above perpendicular. bob
should be moved down. curls too, quiff too. spiky hair too. pigtails are a bit bad
compared to the image. ponytail we could add it if we properly place it», and more for
the body.

- **Crown and visor** no longer hug: hugging spread the crown's rim where it met the
  head and pulled the visor inside it. Both `rest` on the head, upright on its axis (x
  about 0.027, y 0.037-0.039, measured on the ghost); the visor's green shade is painted in its
  band's blue (`recolour`, on the picture, so the light copy bakes it too).
- **Top hat** upright, on the head's axis and bigger; **mortarboard** centred by its
  board (`centre`), not with its tassel; **lightbulb** smaller, straight up, 2-3 cm
  above the head (`perch` with a negative `sink`).
- **Bob, curls, quiff, spiky hair**: lower, a little flatter (`squash` 0.88) and hugging
  more of the head (`hug_to` 0.6): they sat high, their tops standing well above the head.
- **Pigtails and ponytail**: Tripo made both as hoods made for a person's narrow head.
  Hugged, their rims stood off the ghost's head and their insides showed; cut by
  dropping faces, their edges were ragged. Now what hangs is cut off first along clean
  planes (`pieces`), the hood is cut on a slant above the forehead (`slice`), its inside
  dropped, and its outside laid on the head as one even layer (`shell`: Blender's
  shrinkwrap, smoothed, given a thickness). The pigtails' bunches hang at the sides of
  the head, behind and below the eyes; the ponytail's tail stays where Tripo had it, at
  half its size (`stay`). The ponytail goes into the app.
- **Body**: Álvaro's four picks made by Tripo (lab coat, apron, suspenders, sash). The
  sash and the suspenders are wraps (`wear` + `hug`, the suspenders with little
  smoothing); the apron sits on the front only (`front`: hugged from the body's middle,
  its back face wrapped round the back), thinned (`depth`), its waist ties cut off and its
  neck loop, which stood up over the head, replaced by a strap round the back of the neck
  in its own colour (`neck_strap`). **The lab coat stays out**: Tripo made its sleeves
  hanging straight down, the ghost's arms go out from the body, and none of the tries
  (sleeves turned to the hands, sleeves cut off with armholes, as the jacket, as the
  waistcoat) brought the arms through cleanly; every try is on the review page.

## Round 13: the rest of the picks, the lab coat and pigtails again (2026-12-22)

Álvaro's last seven picks (medal, pearls, glasses on a chain, backpack, stethoscope, travel
pillow, coffee mug), and two made again from new pictures (`picture.py` with the idea's
`object` sentence rewritten, pictures 3 and 4, picture 3 picked for both; the first
models are `lab-coat-v1.glb` and `hair-pigtails-v1.glb` in Drive `ghosts/2-tripo/`).

- **On a strap round the neck** (`put` + `strap`): the medal keeps the bottom of Tripo's
  ribbon and the strap goes on in the ribbon's colour (`strap_own`: the colour at the stub's
  top instead of the badge's strap); the glasses lose their legs and Tripo's chain
  (`keep_front`, `keep_above`) and hang from a thin cord in their frame's colour.
- **Pearls** (`beads`): one of Tripo's pearls is cut out of its ring and set round the neck
  `count` times, lower at the front, each just touching the next. Wrapped (`hug`) they came out
  as flat lozenges; pushed out of the body they sank into it.
- **Stethoscope and travel pillow** are wraps; the pillow is turned so its opening is at the
  front, thinned, and pushed out where its hug still dipped into the body (`push`).
- **Backpack** (`put` with `back`): on the back, Tripo's straps cut off, and new ones in its
  colour (`straps`, `pack_straps`): round the side of the neck, down the chest into the front
  of the arm, and from the bag's bottom corner into the back of the arm. The arms are joined
  to the body from z 0.3 to 0.46, so nothing can pass under them.
- **Coffee mug** (`perch`): standing on top of the head, its handle to the side (`FIX`).
- **Lab coat** (replaced in round 14), from a picture with its sleeves held out: its sleeves are cut off before it is
  fitted (`cut_sleeves`: fitted with them, `wear` took their span for the coat's width), its
  sides closed where they were and laid on the body (`lay_closed`), the coat fitted as the
  waistcoat, and new sleeves made from the arms themselves, `gap` off them, in the coat's
  colour, to three quarters of the way to the hand (`shell_sleeves`). Tripo's own sleeves,
  turned onto the arms and wrapped round them (tries 3-10), crumpled into points behind the arm.
- **Pigtails**: a cap with strands now, hugging the whole head with its fringe above the
  eyes (no `shell`, which smoothed the strands away), the tails cut off and hung at the
  sides, angled out so they show above the neck: the head's space ends at z 0.64, about the
  bottom of the eyes, so they can't hang longer.

Every try of every part is on the review page. Checked on the full run: zones pass (pigtails
0.9% outside, max 2%), no part covers the eyes, every pair looks right, and the parts made
before are unchanged. The lab coat's sleeve roots sit hidden inside the body where the arms
join it (11% of its points by `headcheck`, against the jacket's 3.5%): unseen, but triangles
spent for nothing.

## Round 14: the head parts straightened, the body's fixes (2026-12-22)

Álvaro's look at the head: «the lightbulb is tilted … the mic is going inside the ghost … the
eyes land exactly in the middle of the hole that the hair does … the coffee mug should be
rotated too», and at the body: the pocket nearer the middle, the waistcoat and the suspenders
out, the apron and the medal lower, the medal's and the glasses' cords «broken», a
stethoscope he didn't recognise, the travel pillow off-centre and marked, the lab coat's arms,
and the backpack's straps to close below the arms. Every try is a spec for `preview.sh` and a
chip on the review page.

- **The eyes are not in the head's middle**: their middle is at x 0.012, 1.3 cm to the ghost's
  right of the head's (0.025), and the face is turned 2.6 degrees that way. Hair centred on the
  head left the face's opening off the eyes. Each hairstyle is turned (`spin`) until the
  opening, measured row by row from the front, is centred on the eyes: bob -4, quiff -6,
  pigtails -10, ponytail -9, curls and spiky -20 (their locks hang unevenly). The pigtails'
  and the ponytail's sides lie on the head's own outline, so turning moves their parting and
  tail, not their sides.
- **Lightbulb**: Tripo's leans about 20 degrees, so its `FIX` stands it upright (1 degree left).
  **Coffee mug**: turned in `FIX` so its handle points out to the viewer's right.
- **Headset** (`ears` with `ahead` and `boom`): 1.5 cm forward, and its microphone arm laid
  round the face 8 mm off it, slice by slice by its angle round the head (`lay_boom`):
  Tripo's arm ran straight through the ghost's wide face, its tip 6 cm inside.
- **Straps** (`strap_drape`, `strap_lead`): the medal's and the glasses' come down evenly
  from the back of the neck and go on into their ends along a curve that leaves each end the
  way it points. The medal hangs 6 cm lower, with less of Tripo's twisted ribbon.
- **Backpack** (`under`): each strap is one band, over the shoulder, down the chest, under
  the arm (z 0.23-0.26, below where the arm leaves the body at 0.3) and back into the bag,
  laid on the body's outline drawn tight (the hem's bumps made it wave) and kept off the arms.
- **Stethoscope**, made again from a new picture: the classic Y, earpieces up and chest piece
  down, on the front only (`front`), its earpieces joined by a tube round the back of the neck.
- **Travel pillow**: turned 8 degrees so its opening is under the eyes, smoothed whole
  (`polish`) and in one colour (`flat`). **Pocket** 5 cm nearer the middle, **apron** 3 cm lower.
- **Lab coat** fitted as the jacket: its sleeves split off and hung from the arms. Sleeves made
  anew round the arms (round 13's shell, and tubes measured round each arm) crumpled where the
  arm meets the body; that code is gone, as is the waistcoat's armhole code.
- **Apron**: Tripo made it as a garment worn over a body, hollow behind the bib, and the hollow
  showed from the side and below. Only its outer face is kept, welded across Tripo's seams,
  and given 6 mm of thickness towards the body with closed edges (`sheet`).
- **Waistcoat and suspenders** are out of the app (Álvaro didn't like them); their Tripo
  originals stay in Drive.

Checked on the full run (and the apron again with `ONLY=apron`): zones pass, no hairstyle
covers the eyes (the headset's microphone passes under one eye's rim, 1%), every pair looks
right. Seven parts nobody touched (bow tie, bun, cape, headphones, jacket, party hat, scarf)
came out as different bytes but render pixel for pixel the same, so their files stay.

## Round 15: the headset's microphone and the mug (2026-12-22)

Álvaro: «the headset mic is into the eye» and «place [the mug] in the center of the head, not
in a side».

- **Headset**: the microphone at the arm's end is made 0.45 times its size about its middle
  (`thin`), and the arm bent 2 cm down from halfway along (`drop`). The eye's bottom is at
  z 0.68 and the neck's space starts at 0.64 (`zones.py`), where Tripo's 4.5 cm microphone
  didn't fit; the arm now runs at most at 0.664 under the eye, 1.5 cm clear, still 8 mm off the
  face. The arm's mask now also takes the microphone's back, between the cups, which round 14
  left buried in the face. Lowering the arm alone (tries 1-5) went into the neck's space.
- **Coffee mug**: `shift` (2.4 cm across, 1.6 cm back) puts the cup, not its box with the handle,
  on the middle of the top of the head, measured from the head (within 0.3 mm).

Rebuilt with `ONLY=headset` and `ONLY=coffee-mug`: zones pass, neither covers the eyes, no other
part changed.

## Round 16: the crown, the apron made again, the straps checked, the backpack bare (2026-12-22)

- **Crown** (`open`): Tripo closed its floor, and resting on that floor it sat on top of the
  head, its band 2-3 cm above it (Álvaro: «the crown should be closer to the head»). The floor
  is cut away first, and what of it would end up inside the head after; 10% larger, it comes
  down 6 cm until its band sits on the head all round, nothing more than about 5 mm inside.
  Rolling it 3 degrees to follow the head made no visible difference (try 6).
- **Medal** (`strap_loop`): Tripo's ribbon cut to the knot on its ring, and the strap one
  closed band through it (Álvaro: «the medal still not properly wired. make sure that the band
  doesnt break»): its two crumpled stubs read as a break where the strap left them.
- **Straps checked** (`strap_check`, `ends_inside`): every strap is laid round from the back
  and joined there into one piece (before, its two halves met at the back unjoined), its
  width carried along it a step at a time so it can't flip or kink. A strap that isn't one
  piece, turns more than 20 degrees in a step, or doesn't go into what it holds fails the fit.
  The check caught the glasses' cord ending 6 cm off the frame, in the air above it: it is now
  tied to the frame's outer corners (`strap_hinges`) and the legs are cut shorter.
- **Apron**, made again (one Tripo model, $0.40) from a picture of a flat front panel (Álvaro:
  «the apron is not good, either we generate a good one or this one should be removed»). It
  is `put` on the front, made half as thick (`flatten`), bent onto the body (`flush`), with its
  neck loop cut for a strap round the back of the neck and its waist ties cut off. Fitting it
  hugged as a garment (tries 1-4) pinched its top and stood its ties up beside it. The
  first model is `apron-v1.glb` in Drive `ghosts/2-tripo/`; `sheet` went with it.
- **Backpack** without straps (Álvaro: «for the backpack we should remove the bands»), its
  front bent onto the ghost's back (`flush`): flat, it stood off the back at its top. The
  bits of Tripo's straps left at its bottom corners are dropped; `pack_straps` is gone.

## Round 17: the base ghost straightened, every part fitted again (2026-12-22)

- **The base's head made upright** (`STRAIGHTEN`, `straighten` in `assemble.py`): Tripo's base
  ghost leans its head about 4.5 degrees to the viewer's right, so hats sat on the edge of the
  head (Álvaro: «the base ghost is tilted a bit to the right … the crown feels like sitting in
  the edge of the head»). Before anything is fitted, the creator's base turns -4.5 degrees round
  the front axis, about a pivot at the neck (z 0.50): fully above z 0.68, not at all below 0.45,
  a smoothstep between, so the body and hem stay as Tripo made them and the neck has no kink.
  Álvaro chose 4.5 over 3.3 from a preview. The head's middle line is now within 0.5 cm of the
  body's from z 0.55 to 0.80 (it was 2.3-2.8 cm off); above that the head's top is itself a
  little lopsided, 0.75-0.95 cm. Only the creator's base turns: the department ghosts and the
  whole Tripo base (`apps/mobile/assets/ghosts/base.glb`, made by `tripo.py`) are as they were.
- **Its eyes** moved with it: `eyes.json` has a `dressed` entry for the creator's base (the
  `base` entry's eyes turned the same way; the whole base keeps `base`), and `GhostScene` blinks
  the dressed ghost with it. Their bottoms are now level within 1.5 mm. `eyes.py` can't measure
  them on the baked creator base (too few dark texels), so they are computed, and checked by
  drawing them on a front render.
- **Every part fitted again** on it, in one full run. The caps' `at` moved 1.9 cm with the top
  of the head (x 0.025-0.03 → 0.006-0.011), and the moves Álvaro made by hand on the tilted head
  (the bun's `place`, the headphones' `cups`, marked `placed_tilted`) are made in the head's new
  frame; a move saved on the straight base from now on goes in as it is. The hair
  openings are where they were on the eyes (within 2 mm), and no part covers an eye.
- **The stethoscope's neck strap** failed the strap check once it ran on it (39 degrees in one
  step: its two ends are close together at the front and it went into them straight). It now
  hangs as a cord (`neck_drape`), each end reached in one curve, 5 degrees at most.

## Round 18: the head's parts cleaned up (2026-12-23)

Álvaro: «the rest of the head is perfect»; only these eight parts changed, every other part's
file is byte for byte as round 17 left it.

- **Painting over a part's own pictures** (`assemble.py`): the head's rigid parts keep Tripo's
  colour, normal and roughness pictures (`CUT_ONLY`), so a fault painted into them can be fixed
  there.
  - `calm` quiets a patch, chosen by a box (fractions of the part's size) or by a colour range.
    It can average its colours (`paint`), paint it in its typical colour (`match`), keep two
    cloths' colours apart where they meet (`split`), set one clean colour (`colour`), make it flat
    to the light (`flat`) and glossy (`rough`), and smooth its shape (`polish`).
  - `tame` brings colours that are too saturated down to the rest's.
  - `colour_like` repaints a part in another part's median colour, keeping its own shading.
- **Bun** in the hair's colour (`colour_like: hair-bob`; «the same color of the other haircuts»).
- **Crown**: its jewels are one clean violet, glossy and flat to the light, with crisp edges
  (`calm` by their colour range, only patches at least 6 pixels wide, so the gold's sheen is
  left alone).
- **Top hat**: the specks and streaks above its ribbon are painted away, with the hat and the
  ribbon each kept in its own colour (`split`; «noise right on top of the lazo»). Painting the
  whole band one typical colour left a grey, jagged edge.
- **Mortarboard**: the same under its board («noise below the horizontal part»). Smoothing the
  shape there as well opened a dark crease where the cap meets the board, so only the colours
  are painted.
- **Visor**: the bluer stripe across its front is painted like the rest (`match` over its top
  40%). Bringing the saturation down alone (`tame`) didn't remove it.
- **Sprout and coffee mug** placed as Álvaro moved them on the creator page (`place`, the page's
  matrix as saved): the sprout turned about 80 degrees and moved 5 cm, the mug moved about 1.4 cm.
- **Headset** back to its full size (round 15's `thin` undone), with only the microphone arm
  2 cm lower (`drop`; «make the microphone lower without changing the overall shape»). Lowered,
  the arm comes round to the mouth 1.5 cm below the head's slot, in front of the face, so
  `zones.py` allows that and nothing else (`FRONT_ALLOWED`). Shrinking it to fit was round 15,
  which Álvaro didn't want.

## Round 19: the body's parts mended (2026-12-23)

Álvaro's notes on seven body parts; every other part's file is unchanged.

- **Sash**: its rosette keeps its own round shape (`rigid` in `assemble.py`). Fitted with the
  band, `wear` stretches a part by different amounts each way and the hug bends it, so the
  rosette came out a squashed oval («the flower/badge shouldnt be that deformed»). The sash
  is one connected piece, so `rigid` takes the points in a box (fractions of the part's size
  before the fit), puts them back to their shape before the fit, and moves, turns and sizes
  them as one to where the fit put them (Umeyama's best fit), blending a thin edge into the
  fitted band. Making it rounder still (`round`) made its button egg-shaped; Tripo's rosette
  is already round.
- **Lab coat**: made again from a new picture with its sleeves pointing forward and down, as
  the ghost's arms do (picture 6, one Tripo model, $0.40; the one before is
  `lab-coat-v2.glb` in Drive `ghosts/2-tripo/`). Two ways of moving the old sleeves onto the
  arms were tried and dropped: turning the cut-off sleeves round the shoulder tore them and
  left the armholes open, and bending the whole coat from the shoulder out dragged its front
  panels down with them.
- **Medal**: one band over the ring and on round the neck («simply one band that goes over the
  whole of the medal then continues around the neck»). The ring's knot is cut off too
  (`keep_below` 0.55), and the band leaves the ring steeply each way (`strap_rise`) and climbs
  the chest to the neck in one V (`strap_climb`, where round the body a draped strap rises). Before, it
  ran level across the chest, with the knot joining it to the ring.
- **Pearls**: heavier, hanging in a U at the front, 7 cm lower there and level with the neck at
  the back (`sag`). The beads stay the size they were (`bead`), so there are more of them.
- **Glasses**: the legs are cut off completely (`keep_front` 0.1). Their stubs stuck out as
  spikes beside the cord's ends, so the cord didn't read as tied to the frame.
- **Stethoscope**: put on the chest whole, its back bent onto the body (`flush`), instead of
  wrapped round it. The wrap made its tubes lumpy («very irregular»). Its earpieces are still
  joined round the neck (`neck_strap`).
- **Travel pillow**: smoothed 40 times instead of 10, for the dimples on its sides.

## Round 20: two hats made again where Tripo joined them (2026-12-24)

Álvaro: «the hat needs some fixing, it has some noise on the top of the band, right in the
beginning of the top part of the hat. also the mortarboard, right in the interesction. … the
headset is way better, could you still move lower the mic».

The noise on both hats was in the shape, not only the colour: where Tripo fused two pieces
(the top hat's crown and ribbon, the mortarboard's cap and board), the faces along the join
stood up in a jagged saw-tooth, and cutting the part down for the phone made it worse. Round
18's `calm` only painted over it.

- **Top hat**: its crown made again (`remake` with `over`): a round shape turned from the
  outline that rays find on Tripo's (`ray_profile`, `lathe`), its foot hidden inside the
  ribbon, and a thin ring (`flange`) over the ribbon's cut top edge. Brim, ribbon and buckle
  stay Tripo's. Tripo's colours are baked onto the new crown, which is unwrapped as one band
  (`band_uv`): unwrapped as islands, it baked with a seam at every island's edge. Two tries
  were dropped. Straightening the seam's points in place opened gaps once the hat
  was cut down. Making the whole hat again lost the brim's rolled edge.
- **Mortarboard**: its cap and board made again (`remake` with `board`), keeping Tripo's
  button, cord and tassel. A solid remade cap rests on the head lower than Tripo's did, whose
  inner walls met the head first, so a hidden ring (`seat`) sets it where it was, within 1 mm.
  Straightening its seam in place tore it.
- **Headset**: the same shape and size, its microphone 3 cm lower (`drop` 0.05; 0.035 gave
  1.5 cm). Its lowest point is now 0.595, so zones.py's exception for it reaches down to 0.59
  instead of 0.62. The microphone stays in front of the face and covers no eye.
- Both hats are cut to 16,000 triangles for the phone instead of 8,000 (`light_agent.py`), so
  the brim and ribbon kept from Tripo stay smooth.

## Round 21: seven body parts smoothed and set right (2026-12-24)

Álvaro: «THE JACKET HAS SOME noise too, its not too smooth. the band is not properly entering the
evilla of the camera … teh sash is going better but i want the inner circle of teh flower to be
more regular circle. the lab coat is way better within the arms, but there are still some noise
there … the glasses band are good, it may be better to move them a bit closer to the body. the
stethoscope is way better, but we should tilt it a bit so its more centered. in the travel
pillow there is some noise too».

- **Jacket**: most of its noise was its colour. Tripo's picture had patches of other shades on
  its faces, which no averaging in the picture can join across. Its zip, at the phone's size, read
  as a jagged fringe down the opening. It is smoothed whole (`polish` 12, which also takes the
  zip away), pushed back out of the body (`push`) and given one colour (`flat`).
- **Camera**: each strap end goes into the camera (`strap_sink`), through a metal eyelet round
  the strap where it goes in (`lug_style` `eyelet`). Before, the end sat on top of a small
  upright ring. Two other options are on the page for Álvaro: `block`, the end inside a small
  metal block, and no lug with `strap_sink` alone. A flat ring above the corner was dropped,
  as it floated beside the strap.
- **Sash**: the rosette's middle is made again as a true circle (`button`: where its middle is
  seen from the front once fitted, and its radius), as proud as the old one and its edge
  going back to the petals. It is placed by hand: found from the held patch, its middle went
  to the ribbon's tails, which stand further out.
- **Lab coat**: its specks were colour too, and it is given one colour (`flat`). Where its arm
  showed through the sleeve in dents, the sleeve is eased off the arm (`sleeves_clear`, both coats):
  a push per point, smoothed over the sleeve before it is applied. The sleeves'
  cut at |x| = 0.3 runs down the coat's side, and its stray triangles went with the sleeve and
  hung below it. Each sleeve is now only its largest piece (`sleeves_whole`), and the strays
  are dropped. Pushing the sleeves off the arms made spikes. A few small spikes are still left
  at the armpits.
- **Glasses chain**: 8 mm nearer the body (`gap` 0.012). 14 mm (0.006) is on the page too.
- **Stethoscope**: turned 15 degrees and moved 1.2 cm across, so its chest piece hangs under
  the middle of the neck. 8 and 22 degrees are on the page.
- **Travel pillow**: smoothed 80 times instead of 40. Making its surface again (a voxel
  remesh) left specks along its side.

## Round 22: the rosette even, three parts smoother (2026-12-24)

Álvaro: «could we edit the sash pls the lower part of the flower doesnt look as good as the top
petals. the jacket needs to be smoothed. also the lab coat. also the travel pillow».

- **Sash**: Tripo crushed the rosette's lower petals into the band. The petals' front layer
  (between the round middle and 13 cm out, at most 5 cm behind the middle's top) is made again
  as the upper half mirrored onto the lower (`petals` in `rigid`, `even_petals`). The middle,
  the band and the tails behind are left as they are. Repeating one top petal round the circle
  left jagged slivers where the copies met.
- **Jacket**: smoothed 25 times instead of 12. 45 began to show a lump at the hem.
- **Lab coat**: left as round 21 made it. Smoothed (15 and 35 times) and pushed back out of the
  body, the preview took away its left sleeve's dents, but in the creator's detailed fit the
  sleeves shrank into the arms and crumpled when pushed back out.
- `polish` on a worn part is given for 20,000 triangles, as the preview fits it, and is scaled
  by the part's own count (never below what is given): smoothing spreads about one edge a round,
  so the creator's detailed fit, which is what the jacket and the pillow are cut from, kept noise
  the preview had smoothed away.
- The jacket's and lab coat's left sleeve still have dents with specks where the arm meets them.
  They don't come from the jacket's surface, which is smoothed as much as the preview's. They
  come back after smoothing, where the dense detailed arm meets the sleeve.
- **Travel pillow**: smoothed 160 times instead of 80. 300 began to thin it.
